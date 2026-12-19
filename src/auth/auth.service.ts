import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import type { Options } from '@node-rs/argon2';
import { DefaultCategoriesService } from '../categories/default-categories.service.js';
import { parseDurationToMs } from '../config/duration.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { getRefreshExpiresIn } from './auth-cookie.js';
import {
  INVALID_CREDENTIALS_MESSAGE,
  INVALID_REFRESH_TOKEN_MESSAGE,
} from './auth.constants.js';
import type { LoginUserResponseDto } from './dto/login-response.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import type { UserResponseDto } from './dto/register-response.dto.js';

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

const REFRESH_TOKEN_BYTES = 48;
const REFRESH_TOKEN_HASH_ALGORITHM = 'sha256';

export interface RegisterResult {
  user: UserResponseDto;
}

export interface LoginResult {
  user: LoginUserResponseDto;
  accessToken: string;
  refreshToken: string;
}

export interface RefreshResult {
  user: LoginUserResponseDto;
  accessToken: string;
  refreshToken: string;
}

/** Only the SHA-256 hash of a refresh token is stored in the database. */
export function hashRefreshToken(token: string): string {
  return createHash(REFRESH_TOKEN_HASH_ALGORITHM).update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly defaultCategoriesService: DefaultCategoriesService,
    private readonly configService: ConfigService,
  ) {}

  private refreshExpiresAt(): Date {
    return new Date(
      Date.now() + parseDurationToMs(getRefreshExpiresIn(this.configService)),
    );
  }

  private generateRefreshToken(): string {
    return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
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

    try {
      // The account and its default categories are created atomically: a
      // failure in either step rolls back both.
      const user = await this.prisma.$transaction(async (tx) => {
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

      return { user };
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
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();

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
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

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

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        currency: user.currency,
        countryCode: user.countryCode,
        dateFormat: user.dateFormat,
        onboardingCompleted: user.onboardingCompleted,
      },
      accessToken,
      refreshToken,
    };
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
        user: { select: SESSION_USER_SELECT },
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

    return {
      user: stored.user,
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
