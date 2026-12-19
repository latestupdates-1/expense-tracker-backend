import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import type { Options } from '@node-rs/argon2';
import { DefaultCategoriesService } from '../categories/default-categories.service.js';
import { parseDurationToMs } from '../config/duration.js';
import { getAppName, getAppUrl } from '../email/email.config.js';
import { EmailService, maskEmail } from '../email/email.service.js';
import {
  LOGIN_CODE_EMAIL_NAME,
  loginCodeEmailTemplate,
  PASSWORD_CHANGED_EMAIL_NAME,
  passwordChangedEmailTemplate,
  PASSWORD_RESET_CODE_EMAIL_NAME,
  passwordResetCodeEmailTemplate,
  WELCOME_EMAIL_NAME,
  welcomeEmailTemplate,
} from '../email/templates/index.js';
import { AuthCodePurpose, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  getAuthCodeHmacSecret,
  getAuthRateLimitPolicies,
  getOtpMaxAttempts,
  getOtpMaxResends,
  getOtpRequired,
  getOtpResendCooldownSeconds,
  getOtpTtlMinutes,
  getResetCodeTtlMinutes,
  getTrustedDeviceDays,
} from './auth.config.js';
import {
  deriveTrustedDeviceLabel,
  generateOpaqueToken,
  generateOtpCode,
  hashAuthCode,
  hashOpaqueToken,
  isSixDigitCode,
  safeEqualHex,
  stripCodeSeparators,
  truncateNullable,
} from './auth-codes.js';
import { getRefreshExpiresIn } from './auth-cookie.js';
import {
  CHALLENGE_EXPIRED_CODE,
  CHALLENGE_EXPIRED_MESSAGE,
  EMAIL_SEND_FAILED_CODE,
  EMAIL_SEND_FAILED_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  INVALID_REFRESH_TOKEN_MESSAGE,
  OTP_INVALID_CODE,
  OTP_INVALID_MESSAGE,
  OTP_RESEND_COOLDOWN_CODE,
  OTP_RESEND_COOLDOWN_MESSAGE,
  OTP_RESEND_LIMIT_CODE,
  OTP_RESEND_LIMIT_MESSAGE,
  OTP_TOO_MANY_ATTEMPTS_CODE,
  OTP_TOO_MANY_ATTEMPTS_MESSAGE,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  RESET_CODE_INVALID_CODE,
  RESET_CODE_INVALID_MESSAGE,
} from './auth.constants.js';
import { authError } from './auth-errors.js';
import { AuthRateLimiter } from './auth-rate-limiter.js';
import type { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import type { LoginUserResponseDto } from './dto/login-response.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import type { UserResponseDto } from './dto/register-response.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import type { VerifyOtpDto } from './dto/verify-otp.dto.js';

// Argon2id is the library default. Parameters follow current OWASP guidance
// (19 MiB memory, 2 iterations, 1 degree of parallelism).
export const PASSWORD_HASH_OPTIONS: Options = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

// Argon2id hash of a random throwaway value, verified against when an email is
// unknown so response timing does not reveal whether an account exists.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$HwVBuuW0PFwSEYZqLNBzpQ$eo3mP0ObfiT9Lo3snf610uusiUDkKwJF0VBFdVQefIU';

const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const SESSION_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  currency: true,
  countryCode: true,
  dateFormat: true,
  onboardingCompleted: true,
} satisfies Prisma.UserSelect;

const VERIFY_USER_SELECT = {
  ...SESSION_USER_SELECT,
  emailVerifiedAt: true,
} satisfies Prisma.UserSelect;

const REFRESH_TOKEN_BYTES = 48;
const REFRESH_TOKEN_HASH_ALGORITHM = 'sha256';

type SessionUser = {
  id: string;
  name: string;
  email: string;
  currency: string | null;
  countryCode: string | null;
  dateFormat: LoginUserResponseDto['dateFormat'];
  onboardingCompleted: boolean;
};

export interface RegisterResult {
  user: UserResponseDto;
}

export interface AuthRequestContext {
  ip: string;
  userAgent: string | null;
}

export interface LoginSuccessResult {
  kind: 'authenticated';
  user: LoginUserResponseDto;
  accessToken: string;
  refreshToken: string;
}

export interface LoginOtpRequiredResult {
  kind: 'otp_required';
  challengeToken: string;
  requiresOtp: true;
  maskedEmail: string;
  expiresInSeconds: number;
  resendAvailableInSeconds: number;
}

export type LoginResult = LoginSuccessResult | LoginOtpRequiredResult;

export interface OtpChallengeResponse {
  requiresOtp: true;
  maskedEmail: string;
  expiresInSeconds: number;
  resendAvailableInSeconds: number;
}

export interface VerifyOtpResult {
  user: LoginUserResponseDto;
  accessToken: string;
  refreshToken: string;
  trustedDevice?: {
    token: string;
    expiresInDays: number;
  };
}

export interface RefreshResult {
  user: LoginUserResponseDto;
  accessToken: string;
  refreshToken: string;
}

export interface ForgotPasswordResult {
  expiresInSeconds: number;
  resendAvailableInSeconds: number;
}

/** Only the SHA-256 hash of a refresh token is stored in the database. */
export function hashRefreshToken(token: string): string {
  return createHash(REFRESH_TOKEN_HASH_ALGORITHM).update(token).digest('hex');
}

function toSessionUser(user: SessionUser): LoginUserResponseDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    currency: user.currency,
    countryCode: user.countryCode,
    dateFormat: user.dateFormat,
    onboardingCompleted: user.onboardingCompleted,
  };
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly defaultCategoriesService: DefaultCategoriesService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    private readonly rateLimiter: AuthRateLimiter,
  ) {}

  onModuleInit(): void {
    if (
      this.configService.get<string>('NODE_ENV') === 'production' &&
      !getOtpRequired(this.configService)
    ) {
      this.logger.warn(
        'SECURITY WARNING: OTP_REQUIRED=false in production. Login email verification is disabled; accounts are protected by password only.',
      );
    }
  }

  private refreshExpiresAt(): Date {
    return new Date(
      Date.now() + parseDurationToMs(getRefreshExpiresIn(this.configService)),
    );
  }

  private generateRefreshToken(): string {
    return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  }

  private logSecurity(
    event: string,
    fields: {
      userId?: string | null;
      email?: string | null;
      ip: string;
      detail?: string;
    },
  ): void {
    const parts = [
      `event=${event}`,
      `userId=${fields.userId ?? 'none'}`,
      `email=${maskEmail(fields.email ?? null)}`,
      `ip=${fields.ip}`,
    ];
    if (fields.detail) {
      parts.push(fields.detail);
    }
    this.logger.log(`Security ${parts.join(' ')}`);
  }

  private rateLimitedError(retryAfterSeconds: number) {
    return authError({
      status: 429,
      code: RATE_LIMITED_CODE,
      message: RATE_LIMITED_MESSAGE,
      retryAfterSeconds,
    });
  }

  private challengeExpiredError() {
    return authError({
      status: 401,
      code: CHALLENGE_EXPIRED_CODE,
      message: CHALLENGE_EXPIRED_MESSAGE,
      clearChallengeCookie: true,
    });
  }

  private otpTooManyAttemptsError() {
    return authError({
      status: 429,
      code: OTP_TOO_MANY_ATTEMPTS_CODE,
      message: OTP_TOO_MANY_ATTEMPTS_MESSAGE,
      clearChallengeCookie: true,
    });
  }

  private resetCodeInvalidError() {
    return authError({
      status: 400,
      code: RESET_CODE_INVALID_CODE,
      message: RESET_CODE_INVALID_MESSAGE,
    });
  }

  async register(dto: RegisterDto): Promise<RegisterResult> {
    const name = dto.name.trim();
    const email = dto.email.trim().toLowerCase();

    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    // Hash only after the duplicate check so repeated registrations do not
    // consume Argon2 resources unnecessarily.
    const passwordHash = await hash(dto.password, PASSWORD_HASH_OPTIONS);

    let user: UserResponseDto;
    try {
      // The account and its default categories are created atomically: a
      // failure in either step rolls back both.
      user = await this.prisma.$transaction(async (tx) => {
        // `select` never reads the password column, so the hash cannot leak
        // through the returned object.
        const createdUser = await tx.user.create({
          data: { name, email, password: passwordHash },
          select: PUBLIC_USER_SELECT,
        });

        await this.defaultCategoriesService.createDefaultsForUser(
          createdUser.id,
          tx,
        );

        return createdUser;
      });
    } catch (error) {
      // Guards against concurrent registrations that passed the check above.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }

    // The account is committed at this point. A welcome email is attempted
    // exactly once; rendering or enqueueing failures never affect the
    // registration response.
    this.sendWelcomeEmail(user);
    return { user };
  }

  private sendWelcomeEmail(user: UserResponseDto): void {
    try {
      const appName = getAppName(this.configService);
      const appUrl = getAppUrl(this.configService);
      const rendered = welcomeEmailTemplate.render({
        name: user.name,
        appName,
        loginUrl: `${appUrl}/login`,
      });

      this.emailService.sendEmailInBackground({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateName: WELCOME_EMAIL_NAME,
      });
    } catch {
      // Email is best-effort and must never alter the registration response.
    }
  }

  private async createSession(user: {
    id: string;
  }): Promise<{ accessToken: string; refreshToken: string }> {
    // Only the user identifier is placed in the token; jsonwebtoken adds iat/exp.
    const accessToken = await this.jwtService.signAsync({ sub: user.id });

    // Each login starts a new refresh-token family (one browser session).
    const refreshToken = this.generateRefreshToken();
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: hashRefreshToken(refreshToken),
        familyId: randomUUID(),
        userId: user.id,
        expiresAt: this.refreshExpiresAt(),
      },
    });

    return { accessToken, refreshToken };
  }

  private async loginDirect(user: SessionUser): Promise<LoginSuccessResult> {
    const { accessToken, refreshToken } = await this.createSession(user);
    return {
      kind: 'authenticated',
      user: toSessionUser(user),
      accessToken,
      refreshToken,
    };
  }

  private async isTrustedDeviceValid(
    rawToken: string,
    userId: string,
  ): Promise<boolean> {
    const now = new Date();
    const device = await this.prisma.trustedDevice.findFirst({
      where: {
        tokenHash: hashOpaqueToken(rawToken),
        userId,
        expiresAt: { gt: now },
      },
      select: { id: true },
    });
    if (!device) {
      return false;
    }
    await this.prisma.trustedDevice.updateMany({
      where: { id: device.id, expiresAt: { gt: now } },
      data: { lastUsedAt: now },
    });
    return true;
  }

  async login(
    dto: LoginDto,
    context: AuthRequestContext & { trustedDeviceToken?: string | null },
  ): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();
    const policies = getAuthRateLimitPolicies(this.configService);

    const ipDecision = this.rateLimiter.consume(
      `login:ip:${context.ip}`,
      policies.loginIp,
    );
    if (!ipDecision.allowed) {
      this.logSecurity('rate_limited', {
        email,
        ip: context.ip,
        detail: 'endpoint=login reason=ip_limit',
      });
      throw this.rateLimitedError(ipDecision.retryAfterSeconds);
    }

    const failureKey = `login:failed:${context.ip}:${email}`;
    const failureDecision = this.rateLimiter.peek(
      failureKey,
      policies.loginFailure,
    );
    if (!failureDecision.allowed) {
      this.logSecurity('rate_limited', {
        email,
        ip: context.ip,
        detail: 'endpoint=login reason=failed_attempts',
      });
      throw this.rateLimitedError(failureDecision.retryAfterSeconds);
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        ...SESSION_USER_SELECT,
        password: true,
      },
    });

    let passwordMatches = false;
    try {
      passwordMatches = await verify(
        user?.password ?? DUMMY_PASSWORD_HASH,
        dto.password,
      );
    } catch {
      passwordMatches = false;
    }

    // One generic error keeps the response identical for unknown emails and
    // incorrect passwords.
    if (!user || !passwordMatches) {
      this.rateLimiter.record(failureKey, policies.loginFailure);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    if (!getOtpRequired(this.configService)) {
      return this.loginDirect(user);
    }

    if (
      context.trustedDeviceToken &&
      (await this.isTrustedDeviceValid(context.trustedDeviceToken, user.id))
    ) {
      return this.loginDirect(user);
    }

    return this.startLoginOtpChallenge(user, context);
  }

  private async startLoginOtpChallenge(
    user: SessionUser,
    context: AuthRequestContext,
  ): Promise<LoginOtpRequiredResult> {
    const ttlMinutes = getOtpTtlMinutes(this.configService);
    const maxAttempts = getOtpMaxAttempts(this.configService);
    const cooldownSeconds = getOtpResendCooldownSeconds(this.configService);
    const secret = getAuthCodeHmacSecret(this.configService);

    const code = generateOtpCode();
    const codeHash = hashAuthCode(
      secret,
      AuthCodePurpose.LOGIN_OTP,
      user.id,
      code,
    );
    const challengeToken = generateOpaqueToken();
    const challengeHash = hashOpaqueToken(challengeToken);
    const rendered = loginCodeEmailTemplate.render({
      name: user.name,
      code,
      expiresInMinutes: ttlMinutes,
      appName: getAppName(this.configService),
    });

    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
    const ipAddress = truncateNullable(context.ip, 45);
    const userAgent = truncateNullable(context.userAgent, 255);

    const authCode = await this.prisma.$transaction(async (tx) => {
      // Creating a new code invalidates any earlier active LOGIN_OTP code for
      // this user, including its login challenge.
      await tx.authCode.updateMany({
        where: {
          userId: user.id,
          purpose: AuthCodePurpose.LOGIN_OTP,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      return tx.authCode.create({
        data: {
          userId: user.id,
          purpose: AuthCodePurpose.LOGIN_OTP,
          codeHash,
          challengeHash,
          expiresAt,
          maxAttempts,
          lastSentAt: now,
          ipAddress,
          userAgent,
        },
        select: { id: true },
      });
    });

    try {
      await this.emailService.sendEmail({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateName: LOGIN_CODE_EMAIL_NAME,
      });
    } catch {
      await this.deleteAuthCodeQuietly(authCode.id);
      this.logSecurity('login_otp_failed', {
        userId: user.id,
        email: user.email,
        ip: context.ip,
        detail: 'stage=email_send',
      });
      throw authError({
        status: 503,
        code: EMAIL_SEND_FAILED_CODE,
        message: EMAIL_SEND_FAILED_MESSAGE,
      });
    }

    this.logSecurity('login_otp_sent', {
      userId: user.id,
      email: user.email,
      ip: context.ip,
    });

    return {
      kind: 'otp_required',
      challengeToken,
      requiresOtp: true,
      maskedEmail: maskEmail(user.email),
      expiresInSeconds: ttlMinutes * 60,
      resendAvailableInSeconds: cooldownSeconds,
    };
  }

  private async deleteAuthCodeQuietly(id: string): Promise<void> {
    try {
      await this.prisma.authCode.deleteMany({ where: { id } });
    } catch {
      this.logger.warn('Failed to delete an auth code after email failure');
    }
  }

  async verifyOtp(
    dto: VerifyOtpDto,
    context: AuthRequestContext & { challengeToken?: string | null },
  ): Promise<VerifyOtpResult> {
    const policies = getAuthRateLimitPolicies(this.configService);
    const ipDecision = this.rateLimiter.consume(
      `verify-otp:ip:${context.ip}`,
      policies.verifyOtpIp,
    );
    if (!ipDecision.allowed) {
      this.logSecurity('rate_limited', {
        ip: context.ip,
        detail: 'endpoint=verify-otp reason=ip_limit',
      });
      throw this.rateLimitedError(ipDecision.retryAfterSeconds);
    }

    if (!context.challengeToken) {
      throw this.challengeExpiredError();
    }

    const now = new Date();
    const record = await this.prisma.authCode.findUnique({
      where: { challengeHash: hashOpaqueToken(context.challengeToken) },
      select: {
        id: true,
        userId: true,
        purpose: true,
        codeHash: true,
        expiresAt: true,
        attempts: true,
        maxAttempts: true,
        consumedAt: true,
        user: { select: VERIFY_USER_SELECT },
      },
    });

    if (
      !record ||
      record.purpose !== AuthCodePurpose.LOGIN_OTP ||
      record.consumedAt !== null ||
      record.expiresAt.getTime() <= now.getTime()
    ) {
      throw this.challengeExpiredError();
    }

    const normalizedCode = stripCodeSeparators(dto.code ?? '');
    const codeMatches =
      isSixDigitCode(normalizedCode) &&
      safeEqualHex(
        hashAuthCode(
          getAuthCodeHmacSecret(this.configService),
          AuthCodePurpose.LOGIN_OTP,
          record.userId,
          normalizedCode,
        ),
        record.codeHash,
      );

    if (!codeMatches) {
      await this.handleWrongOtp(record, context.ip);
    }

    // Atomic single-use consumption: parallel correct guesses cannot both win,
    // and a concurrent wrong guess that exhausts attempts blocks consumption.
    const consumed = await this.prisma.authCode.updateManyAndReturn({
      where: {
        id: record.id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: record.maxAttempts },
      },
      data: { consumedAt: now },
      select: { id: true },
    });

    if (consumed.length !== 1) {
      const latest = await this.prisma.authCode.findUnique({
        where: { id: record.id },
        select: { attempts: true, maxAttempts: true, consumedAt: true },
      });
      if (latest && latest.attempts >= latest.maxAttempts) {
        if (latest.consumedAt === null) {
          await this.prisma.authCode.updateMany({
            where: { id: record.id, consumedAt: null },
            data: { consumedAt: now },
          });
        }
        throw this.otpTooManyAttemptsError();
      }
      throw this.challengeExpiredError();
    }

    await this.prisma.user.updateMany({
      where: { id: record.userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: now },
    });

    const session = await this.createSession(record.user);

    let trustedDevice: VerifyOtpResult['trustedDevice'];
    if (dto.rememberDevice === true) {
      const token = generateOpaqueToken();
      const days = getTrustedDeviceDays(this.configService);
      const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1_000);
      await this.prisma.trustedDevice.create({
        data: {
          userId: record.userId,
          tokenHash: hashOpaqueToken(token),
          label: deriveTrustedDeviceLabel(context.userAgent),
          createdAt: now,
          lastUsedAt: now,
          expiresAt,
        },
      });
      trustedDevice = { token, expiresInDays: days };
      this.logSecurity('trusted_device_created', {
        userId: record.userId,
        email: record.user.email,
        ip: context.ip,
      });
    }

    this.logSecurity('login_otp_verified', {
      userId: record.userId,
      email: record.user.email,
      ip: context.ip,
    });

    return {
      user: toSessionUser(record.user),
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      ...(trustedDevice ? { trustedDevice } : {}),
    };
  }

  private async handleWrongOtp(
    record: {
      id: string;
      userId: string;
      maxAttempts: number;
      user: { email: string };
    },
    ip: string,
  ): Promise<never> {
    const now = new Date();
    const updated = await this.prisma.authCode.updateManyAndReturn({
      where: {
        id: record.id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: record.maxAttempts },
      },
      data: { attempts: { increment: 1 } },
      select: { attempts: true, maxAttempts: true },
    });

    if (updated.length === 0) {
      const latest = await this.prisma.authCode.findUnique({
        where: { id: record.id },
        select: { attempts: true, maxAttempts: true, consumedAt: true },
      });
      if (latest && latest.attempts >= latest.maxAttempts) {
        if (latest.consumedAt === null) {
          await this.prisma.authCode.updateMany({
            where: { id: record.id, consumedAt: null },
            data: { consumedAt: now },
          });
        }
        throw this.otpTooManyAttemptsError();
      }
      throw this.challengeExpiredError();
    }

    const updatedCode = updated[0];
    const attemptsRemaining = Math.max(
      0,
      updatedCode.maxAttempts - updatedCode.attempts,
    );

    this.logSecurity('login_otp_failed', {
      userId: record.userId,
      email: record.user.email,
      ip,
      detail: `attemptsRemaining=${attemptsRemaining}`,
    });

    if (updatedCode.attempts >= updatedCode.maxAttempts) {
      await this.prisma.authCode.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: now },
      });
      this.logSecurity('login_otp_locked', {
        userId: record.userId,
        email: record.user.email,
        ip,
      });
      throw this.otpTooManyAttemptsError();
    }

    throw authError({
      status: 400,
      code: OTP_INVALID_CODE,
      message: OTP_INVALID_MESSAGE,
      extra: { attemptsRemaining },
    });
  }

  async resendOtp(
    context: AuthRequestContext & { challengeToken?: string | null },
  ): Promise<OtpChallengeResponse> {
    if (!context.challengeToken) {
      throw this.challengeExpiredError();
    }

    const now = new Date();
    const challengeHash = hashOpaqueToken(context.challengeToken);
    const record = await this.prisma.authCode.findUnique({
      where: { challengeHash },
      select: {
        id: true,
        userId: true,
        purpose: true,
        expiresAt: true,
        resendCount: true,
        lastSentAt: true,
        consumedAt: true,
        user: { select: { name: true, email: true } },
      },
    });

    if (
      !record ||
      record.purpose !== AuthCodePurpose.LOGIN_OTP ||
      record.consumedAt !== null ||
      record.expiresAt.getTime() <= now.getTime()
    ) {
      throw this.challengeExpiredError();
    }

    const maxResends = getOtpMaxResends(this.configService);
    const cooldownSeconds = getOtpResendCooldownSeconds(this.configService);
    const ttlMinutes = getOtpTtlMinutes(this.configService);
    const cooldownMs = cooldownSeconds * 1_000;

    const limitError = () => {
      this.logSecurity('rate_limited', {
        userId: record.userId,
        email: record.user.email,
        ip: context.ip,
        detail: 'endpoint=resend-otp reason=resend_limit',
      });
      return authError({
        status: 429,
        code: OTP_RESEND_LIMIT_CODE,
        message: OTP_RESEND_LIMIT_MESSAGE,
        clearChallengeCookie: true,
      });
    };

    const cooldownError = (retryAfterSeconds: number) => {
      this.logSecurity('rate_limited', {
        userId: record.userId,
        email: record.user.email,
        ip: context.ip,
        detail: 'endpoint=resend-otp reason=cooldown',
      });
      return authError({
        status: 429,
        code: OTP_RESEND_COOLDOWN_CODE,
        message: OTP_RESEND_COOLDOWN_MESSAGE,
        retryAfterSeconds,
      });
    };

    if (record.resendCount >= maxResends) {
      await this.prisma.authCode.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: now },
      });
      throw limitError();
    }

    const elapsedMs = now.getTime() - record.lastSentAt.getTime();
    if (elapsedMs < cooldownMs) {
      throw cooldownError(Math.ceil((cooldownMs - elapsedMs) / 1_000));
    }

    const secret = getAuthCodeHmacSecret(this.configService);
    const code = generateOtpCode();
    const codeHash = hashAuthCode(
      secret,
      AuthCodePurpose.LOGIN_OTP,
      record.userId,
      code,
    );
    const rendered = loginCodeEmailTemplate.render({
      name: record.user.name,
      code,
      expiresInMinutes: ttlMinutes,
      appName: getAppName(this.configService),
    });
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
    const cooldownThreshold = new Date(now.getTime() - cooldownMs);

    const updated = await this.prisma.authCode.updateManyAndReturn({
      where: {
        id: record.id,
        consumedAt: null,
        expiresAt: { gt: now },
        resendCount: { lt: maxResends },
        lastSentAt: { lte: cooldownThreshold },
      },
      data: {
        codeHash,
        attempts: 0,
        resendCount: { increment: 1 },
        lastSentAt: now,
        expiresAt,
        ipAddress: truncateNullable(context.ip, 45),
        userAgent: truncateNullable(context.userAgent, 255),
      },
      select: { id: true, resendCount: true },
    });

    if (updated.length !== 1) {
      const latest = await this.prisma.authCode.findUnique({
        where: { id: record.id },
        select: {
          consumedAt: true,
          expiresAt: true,
          resendCount: true,
          lastSentAt: true,
        },
      });
      if (!latest || latest.consumedAt !== null) {
        throw this.challengeExpiredError();
      }
      if (latest.expiresAt.getTime() <= now.getTime()) {
        throw this.challengeExpiredError();
      }
      if (latest.resendCount >= maxResends) {
        throw limitError();
      }
      const remainingMs =
        latest.lastSentAt.getTime() + cooldownMs - now.getTime();
      throw cooldownError(Math.max(1, Math.ceil(remainingMs / 1_000)));
    }

    try {
      await this.emailService.sendEmail({
        to: record.user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateName: LOGIN_CODE_EMAIL_NAME,
      });
    } catch {
      await this.deleteAuthCodeQuietly(record.id);
      this.logSecurity('login_otp_failed', {
        userId: record.userId,
        email: record.user.email,
        ip: context.ip,
        detail: 'stage=resend_email_send',
      });
      throw authError({
        status: 503,
        code: EMAIL_SEND_FAILED_CODE,
        message: EMAIL_SEND_FAILED_MESSAGE,
        clearChallengeCookie: true,
      });
    }

    this.logSecurity('login_otp_sent', {
      userId: record.userId,
      email: record.user.email,
      ip: context.ip,
      detail: `resendCount=${updated[0].resendCount}`,
    });

    return {
      requiresOtp: true,
      maskedEmail: maskEmail(record.user.email),
      expiresInSeconds: ttlMinutes * 60,
      resendAvailableInSeconds: cooldownSeconds,
    };
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
    context: AuthRequestContext,
  ): Promise<ForgotPasswordResult> {
    const email = dto.email.trim().toLowerCase();
    const policies = getAuthRateLimitPolicies(this.configService);

    const ipDecision = this.rateLimiter.consume(
      `forgot-password:ip:${context.ip}`,
      policies.forgotPasswordIp,
    );
    if (!ipDecision.allowed) {
      this.logSecurity('rate_limited', {
        email,
        ip: context.ip,
        detail: 'endpoint=forgot-password reason=ip_limit',
      });
      throw this.rateLimitedError(ipDecision.retryAfterSeconds);
    }

    const resetTtlMinutes = getResetCodeTtlMinutes(this.configService);
    const cooldownSeconds = getOtpResendCooldownSeconds(this.configService);

    // Everything that depends on account existence runs after the response is
    // scheduled, so response timing and body are identical for known and
    // unknown emails. Failures are swallowed and logged without secrets.
    void this.processForgotPassword(email, context, policies).catch(() => {
      this.logger.warn('Background password reset request failed');
    });

    return {
      expiresInSeconds: resetTtlMinutes * 60,
      resendAvailableInSeconds: cooldownSeconds,
    };
  }

  private async processForgotPassword(
    email: string,
    context: AuthRequestContext,
    policies: ReturnType<typeof getAuthRateLimitPolicies>,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true },
    });
    if (!user) {
      return;
    }

    const emailKey = `forgot-password:email:${email}`;
    const now = new Date();
    const cooldownSeconds = getOtpResendCooldownSeconds(this.configService);
    const cooldownMs = cooldownSeconds * 1_000;

    const newest = await this.prisma.authCode.findFirst({
      where: { userId: user.id, purpose: AuthCodePurpose.PASSWORD_RESET },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (
      newest &&
      now.getTime() - newest.createdAt.getTime() < cooldownMs
    ) {
      this.logSecurity('password_reset_requested', {
        userId: user.id,
        email: user.email,
        ip: context.ip,
        detail: 'outcome=cooldown_skipped',
      });
      return;
    }

    const emailDecision = this.rateLimiter.consume(
      emailKey,
      policies.forgotPasswordEmail,
    );
    if (!emailDecision.allowed) {
      this.logSecurity('rate_limited', {
        userId: user.id,
        email: user.email,
        ip: context.ip,
        detail: 'endpoint=forgot-password reason=email_limit',
      });
      return;
    }

    const ttlMinutes = getResetCodeTtlMinutes(this.configService);
    const maxAttempts = getOtpMaxAttempts(this.configService);
    const code = generateOtpCode();
    const codeHash = hashAuthCode(
      getAuthCodeHmacSecret(this.configService),
      AuthCodePurpose.PASSWORD_RESET,
      user.id,
      code,
    );
    const rendered = passwordResetCodeEmailTemplate.render({
      name: user.name,
      code,
      expiresInMinutes: ttlMinutes,
      appName: getAppName(this.configService),
    });
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
    const ipAddress = truncateNullable(context.ip, 45);
    const userAgent = truncateNullable(context.userAgent, 255);

    await this.prisma.$transaction(async (tx) => {
      await tx.authCode.updateMany({
        where: {
          userId: user.id,
          purpose: AuthCodePurpose.PASSWORD_RESET,
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      await tx.authCode.create({
        data: {
          userId: user.id,
          purpose: AuthCodePurpose.PASSWORD_RESET,
          codeHash,
          expiresAt,
          maxAttempts,
          lastSentAt: now,
          ipAddress,
          userAgent,
        },
      });
    });

    this.logSecurity('password_reset_requested', {
      userId: user.id,
      email: user.email,
      ip: context.ip,
    });

    this.emailService.sendEmailInBackground({
      to: user.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      templateName: PASSWORD_RESET_CODE_EMAIL_NAME,
    });
  }

  async resetPassword(
    dto: ResetPasswordDto,
    context: Pick<AuthRequestContext, 'ip'>,
  ): Promise<void> {
    const email = dto.email.trim().toLowerCase();
    const policies = getAuthRateLimitPolicies(this.configService);

    const ipDecision = this.rateLimiter.consume(
      `reset-password:ip:${context.ip}`,
      policies.resetPasswordIp,
    );
    if (!ipDecision.allowed) {
      this.logSecurity('rate_limited', {
        email,
        ip: context.ip,
        detail: 'endpoint=reset-password reason=ip_limit',
      });
      throw this.rateLimitedError(ipDecision.retryAfterSeconds);
    }

    const now = new Date();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, emailVerifiedAt: true },
    });
    if (!user) {
      throw this.resetCodeInvalidError();
    }

    const activeCode = await this.prisma.authCode.findFirst({
      where: {
        userId: user.id,
        purpose: AuthCodePurpose.PASSWORD_RESET,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        codeHash: true,
        attempts: true,
        maxAttempts: true,
      },
    });
    if (!activeCode) {
      throw this.resetCodeInvalidError();
    }

    if (activeCode.attempts >= activeCode.maxAttempts) {
      await this.prisma.authCode.updateMany({
        where: { id: activeCode.id, consumedAt: null },
        data: { consumedAt: now },
      });
      throw this.resetCodeInvalidError();
    }

    const normalizedCode = stripCodeSeparators(dto.code ?? '');
    const codeMatches =
      isSixDigitCode(normalizedCode) &&
      safeEqualHex(
        hashAuthCode(
          getAuthCodeHmacSecret(this.configService),
          AuthCodePurpose.PASSWORD_RESET,
          user.id,
          normalizedCode,
        ),
        activeCode.codeHash,
      );

    if (!codeMatches) {
      const updated = await this.prisma.authCode.updateManyAndReturn({
        where: {
          id: activeCode.id,
          consumedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: activeCode.maxAttempts },
        },
        data: { attempts: { increment: 1 } },
        select: { attempts: true, maxAttempts: true },
      });
      if (
        updated.length === 1 &&
        updated[0].attempts >= updated[0].maxAttempts
      ) {
        await this.prisma.authCode.updateMany({
          where: { id: activeCode.id, consumedAt: null },
          data: { consumedAt: now },
        });
      }
      throw this.resetCodeInvalidError();
    }

    const newPasswordHash = await hash(dto.newPassword, PASSWORD_HASH_OPTIONS);
    const changedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      // Conditional consumption makes the reset single-use even under
      // concurrent requests with the same valid code.
      const consumed = await tx.authCode.updateMany({
        where: {
          id: activeCode.id,
          userId: user.id,
          purpose: AuthCodePurpose.PASSWORD_RESET,
          consumedAt: null,
          expiresAt: { gt: changedAt },
          attempts: { lt: activeCode.maxAttempts },
        },
        data: { consumedAt: changedAt },
      });
      if (consumed.count !== 1) {
        throw this.resetCodeInvalidError();
      }

      await tx.user.update({
        where: { id: user.id },
        data: {
          password: newPasswordHash,
          passwordChangedAt: changedAt,
          ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: changedAt }),
        },
      });

      // A password reset removes every trusted device and revokes existing
      // refresh tokens so old sessions cannot mint new access tokens.
      await tx.trustedDevice.deleteMany({ where: { userId: user.id } });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: changedAt },
      });
    });

    this.sendPasswordChangedEmail(user, changedAt);
    this.logSecurity('password_reset_completed', {
      userId: user.id,
      email: user.email,
      ip: context.ip,
    });
  }

  private sendPasswordChangedEmail(
    user: { name: string; email: string },
    changedAt: Date,
  ): void {
    try {
      const appName = getAppName(this.configService);
      const appUrl = getAppUrl(this.configService);
      const rendered = passwordChangedEmailTemplate.render({
        name: user.name,
        appName,
        changedAt,
        resetUrl: `${appUrl}/forgot-password`,
      });
      this.emailService.sendEmailInBackground({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateName: PASSWORD_CHANGED_EMAIL_NAME,
      });
    } catch {
      // Email is best-effort and must never affect the reset response.
    }
  }

  /**
   * Rotates a valid refresh token: the presented token is revoked and a new
   * token in the same family is issued together with a fresh access token.
   * Presenting an already-rotated (revoked) token revokes the whole family,
   * which limits the damage when a token is stolen and replayed.
   */
  async refresh(rawToken: string): Promise<RefreshResult> {
    if (!rawToken) {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
    }

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
      select: {
        id: true,
        userId: true,
        familyId: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        user: {
          select: { ...SESSION_USER_SELECT, passwordChangedAt: true },
        },
      },
    });

    if (!stored) {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
    }

    if (stored.revokedAt) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
    }

    // Defense in depth for a password-reset race: a refresh token created
    // before passwordChangedAt must not extend an old session.
    if (
      stored.createdAt &&
      stored.user.passwordChangedAt &&
      stored.createdAt.getTime() < stored.user.passwordChangedAt.getTime()
    ) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
    }

    const accessToken = await this.jwtService.signAsync({
      sub: stored.userId,
    });
    const nextRefreshToken = this.generateRefreshToken();
    const expiresAt = this.refreshExpiresAt();
    const now = new Date();

    const rotated = await this.prisma.$transaction(async (tx) => {
      // Conditional revoke makes rotation single-use even under concurrent
      // refresh requests: only one caller can flip revokedAt from null.
      const revoked = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (revoked.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(nextRefreshToken),
          familyId: stored.familyId,
          userId: stored.userId,
          expiresAt,
        },
      });
      return true;
    });

    if (!rotated) {
      // Another request rotated this token first: treat it as reuse.
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
    }

    const { passwordChangedAt: _passwordChangedAt, ...sessionUser } =
      stored.user;

    return {
      user: sessionUser,
      accessToken,
      refreshToken: nextRefreshToken,
    };
  }

  /** Revokes the refresh-token family of the presented token, if any. */
  async logout(rawToken: string | null): Promise<void> {
    if (!rawToken) {
      return;
    }

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
      select: { familyId: true },
    });
    if (!stored) {
      return;
    }

    await this.revokeFamily(stored.familyId);
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
