import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBody,
  ApiCookieAuth,
  ApiExtraModels,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ResponseMessage } from '../common/decorators/response-message.decorator.js';
import { ApiErrorResponseDto } from '../common/dto/api-response.dto.js';
import {
  ApiStandardErrors,
  ApiSuccessResponse,
} from '../common/swagger/api-responses.js';
import { getCorsOrigins } from '../config/app.config.js';
import { SWAGGER_COOKIE_AUTH } from '../config/swagger.config.js';
import {
  AUTH_COOKIE_NAME,
  CHALLENGE_EXPIRED_CODE,
  CHALLENGE_EXPIRED_MESSAGE,
  EMAIL_SEND_FAILED_CODE,
  EMAIL_SEND_FAILED_MESSAGE,
  FORGOT_PASSWORD_MESSAGE,
  INVALID_REFRESH_TOKEN_MESSAGE,
  LOGIN_CHALLENGE_COOKIE_NAME,
  OTP_INVALID_CODE,
  OTP_INVALID_MESSAGE,
  OTP_REQUIRED_MESSAGE,
  OTP_RESEND_COOLDOWN_CODE,
  PASSWORD_UPDATED_MESSAGE,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  REFRESH_COOKIE_NAME,
  RESET_CODE_INVALID_CODE,
  RESET_CODE_INVALID_MESSAGE,
  TRUSTED_DEVICE_COOKIE_NAME,
} from './auth.constants.js';
import {
  extractLoginChallengeFromRequest,
  extractRefreshTokenFromRequest,
  extractTrustedDeviceFromRequest,
  getAccessTokenCookieOptions,
  getClearAccessTokenCookieOptions,
  getClearLoginChallengeCookieOptions,
  getClearRefreshTokenCookieOptions,
  getLoginChallengeCookieOptions,
  getRefreshTokenCookieOptions,
  getTrustedDeviceCookieOptions,
} from './auth-cookie.js';
import { AuthHttpException } from './auth-errors.js';
import { AuthService } from './auth.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { getClientIp } from './client-ip.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { CurrentUserResponseDto } from './dto/current-user-response.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import {
  LoginOtpRequiredResponseDto,
  LoginResponseDto,
} from './dto/login-response.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterResponseDto } from './dto/register-response.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { isTrustedRequestOrigin } from './request-origin.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private getUserAgent(request: Request): string | null {
    const header = request.headers['user-agent'];
    return typeof header === 'string' ? header : null;
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Account created successfully')
  @ApiOperation({ summary: 'Register a new user account' })
  @ApiBody({ type: RegisterDto })
  @ApiSuccessResponse({
    status: HttpStatus.CREATED,
    type: RegisterResponseDto,
    message: 'Account created successfully',
    example: {
      user: {
        id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
        name: 'Ngabo Oreste',
        email: 'oreste@example.com',
        createdAt: '2026-12-17T12:00:00.000Z',
      },
    },
  })
  @ApiStandardErrors(400, 409, 500)
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage((data: unknown) =>
    (data as { requiresOtp?: boolean } | null)?.requiresOtp === true
      ? OTP_REQUIRED_MESSAGE
      : 'Login successful',
  )
  @ApiExtraModels(LoginOtpRequiredResponseDto)
  @ApiOperation({
    summary: 'Log in and set the HttpOnly access token cookie',
    description:
      'With valid credentials, sets the HttpOnly `access_token` and `refresh_token` cookies and returns the user. When email OTP verification is required (the default, unless `OTP_REQUIRED=false` or a valid `trusted_device` cookie exists), no access cookie is set; instead a `login_challenge` cookie is set and the response has `message: "Verification code sent"` with `data.requiresOtp === true`. Existing clients can detect this variant via `data.requiresOtp === true`.',
  })
  @ApiBody({ type: LoginDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: LoginResponseDto,
    message: 'Login successful',
    description:
      'Login successful. Sets the HttpOnly `access_token` cookie; the token is not returned in the JSON body. When OTP is required the response instead has `message: "Verification code sent"` and `data: { requiresOtp: true, maskedEmail, expiresInSeconds, resendAvailableInSeconds }` with a `login_challenge` cookie and no `access_token`.',
    example: {
      user: {
        id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
        name: 'Ngabo Oreste',
        email: 'oreste@example.com',
        currency: 'RWF',
        countryCode: 'RW',
        dateFormat: 'DD_MM_YYYY',
        onboardingCompleted: true,
      },
    },
  })
  @ApiStandardErrors(400, 429, 500, 503, {
    429: {
      description: 'Too many login requests or failed attempts',
      message: RATE_LIMITED_MESSAGE,
      code: RATE_LIMITED_CODE,
      data: { code: RATE_LIMITED_CODE, retryAfterSeconds: 60 },
    },
    503: {
      description: 'The verification code email could not be sent',
      message: EMAIL_SEND_FAILED_MESSAGE,
      code: EMAIL_SEND_FAILED_CODE,
    },
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid email or password',
    content: {
      'application/json': {
        schema: { $ref: getSchemaPath(ApiErrorResponseDto) },
        example: { success: false, message: 'Invalid email or password' },
      },
    },
  })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto, {
      ip: getClientIp(request),
      userAgent: this.getUserAgent(request),
      trustedDeviceToken: extractTrustedDeviceFromRequest(request),
    });

    if (result.kind === 'otp_required') {
      response.cookie(
        LOGIN_CHALLENGE_COOKIE_NAME,
        result.challengeToken,
        getLoginChallengeCookieOptions(this.configService),
      );
      return {
        requiresOtp: true as const,
        maskedEmail: result.maskedEmail,
        expiresInSeconds: result.expiresInSeconds,
        resendAvailableInSeconds: result.resendAvailableInSeconds,
      };
    }

    response.cookie(
      AUTH_COOKIE_NAME,
      result.accessToken,
      getAccessTokenCookieOptions(this.configService),
    );
    response.cookie(
      REFRESH_COOKIE_NAME,
      result.refreshToken,
      getRefreshTokenCookieOptions(this.configService),
    );

    return { user: result.user };
  }

  @Post('login/verify-otp')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Login successful')
  @ApiOperation({
    summary: 'Verify the emailed login code and finish signing in',
    description:
      'Reads the `login_challenge` cookie, consumes the 6-digit code (spaces and hyphens are ignored), clears the challenge cookie and sets the same `access_token`/`refresh_token` cookies as login. With `rememberDevice: true` a `trusted_device` cookie is also set. Wrong codes return `data.attemptsRemaining`; the fifth wrong code locks the challenge.',
  })
  @ApiBody({ type: VerifyOtpDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: LoginResponseDto,
    message: 'Login successful',
    description:
      'Verified. Sets the HttpOnly `access_token` and `refresh_token` cookies, clears `login_challenge`, and optionally sets `trusted_device`.',
    example: {
      user: {
        id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
        name: 'Ngabo Oreste',
        email: 'oreste@example.com',
        currency: 'RWF',
        countryCode: 'RW',
        dateFormat: 'DD_MM_YYYY',
        onboardingCompleted: true,
      },
    },
  })
  @ApiStandardErrors(400, 429, 500, {
    400: {
      description: 'Wrong code',
      message: OTP_INVALID_MESSAGE,
      code: OTP_INVALID_CODE,
      data: { code: OTP_INVALID_CODE, attemptsRemaining: 4 },
    },
    401: {
      description: 'Missing, expired, consumed or unknown login challenge',
      message: CHALLENGE_EXPIRED_MESSAGE,
      code: CHALLENGE_EXPIRED_CODE,
    },
    429: {
      description:
        'Too many verify requests or incorrect attempts; Retry-After is set when rate limited',
      message: RATE_LIMITED_MESSAGE,
      code: RATE_LIMITED_CODE,
      data: { code: RATE_LIMITED_CODE, retryAfterSeconds: 60 },
    },
  })
  async verifyOtp(
    @Body() dto: VerifyOtpDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      const result = await this.authService.verifyOtp(dto, {
        ip: getClientIp(request),
        userAgent: this.getUserAgent(request),
        challengeToken: extractLoginChallengeFromRequest(request),
      });

      response.clearCookie(
        LOGIN_CHALLENGE_COOKIE_NAME,
        getClearLoginChallengeCookieOptions(this.configService),
      );
      response.cookie(
        AUTH_COOKIE_NAME,
        result.accessToken,
        getAccessTokenCookieOptions(this.configService),
      );
      response.cookie(
        REFRESH_COOKIE_NAME,
        result.refreshToken,
        getRefreshTokenCookieOptions(this.configService),
      );
      if (result.trustedDevice) {
        response.cookie(
          TRUSTED_DEVICE_COOKIE_NAME,
          result.trustedDevice.token,
          getTrustedDeviceCookieOptions(this.configService),
        );
      }

      return { user: result.user };
    } catch (error) {
      if (error instanceof AuthHttpException && error.clearChallengeCookie) {
        response.clearCookie(
          LOGIN_CHALLENGE_COOKIE_NAME,
          getClearLoginChallengeCookieOptions(this.configService),
        );
      }
      throw error;
    }
  }

  @Post('login/resend-otp')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(OTP_REQUIRED_MESSAGE)
  @ApiOperation({
    summary: 'Resend the login verification code for the current challenge',
    description:
      'Reads `login_challenge`, replaces the active code (resetting attempts and expiry) while preserving the challenge cookie, and emails a new code. Enforces the resend cooldown and maximum resends per challenge.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: OTP_REQUIRED_MESSAGE,
    example: {
      requiresOtp: true,
      maskedEmail: 'o***@example.com',
      expiresInSeconds: 600,
      resendAvailableInSeconds: 60,
    },
  })
  @ApiStandardErrors(401, 429, 500, 503, {
    429: {
      description: 'Resend cooldown active or resend limit reached',
      message: RATE_LIMITED_MESSAGE,
      code: RATE_LIMITED_CODE,
      data: { code: OTP_RESEND_COOLDOWN_CODE, retryAfterSeconds: 60 },
    },
    503: {
      description: 'The verification code email could not be sent',
      message: EMAIL_SEND_FAILED_MESSAGE,
      code: EMAIL_SEND_FAILED_CODE,
    },
  })
  async resendOtp(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      return await this.authService.resendOtp({
        ip: getClientIp(request),
        userAgent: this.getUserAgent(request),
        challengeToken: extractLoginChallengeFromRequest(request),
      });
    } catch (error) {
      if (error instanceof AuthHttpException && error.clearChallengeCookie) {
        response.clearCookie(
          LOGIN_CHALLENGE_COOKIE_NAME,
          getClearLoginChallengeCookieOptions(this.configService),
        );
      }
      throw error;
    }
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(FORGOT_PASSWORD_MESSAGE)
  @ApiOperation({
    summary: 'Request a password reset code by email',
    description:
      'Always returns the same 200 body whether or not an account exists. For existing accounts a 6-digit code is created and emailed in the background; requests within the resend cooldown or hourly per-email code limit still return 200 but send nothing.',
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: FORGOT_PASSWORD_MESSAGE,
    example: {
      expiresInSeconds: 600,
      resendAvailableInSeconds: 60,
    },
  })
  @ApiStandardErrors(400, 429, 500, {
    429: {
      description: 'Too many forgot-password requests from this IP',
      message: RATE_LIMITED_MESSAGE,
      code: RATE_LIMITED_CODE,
      data: { code: RATE_LIMITED_CODE, retryAfterSeconds: 60 },
    },
  })
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() request: Request) {
    return this.authService.forgotPassword(dto, {
      ip: getClientIp(request),
      userAgent: this.getUserAgent(request),
    });
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(PASSWORD_UPDATED_MESSAGE)
  @ApiOperation({
    summary: 'Reset the password with an emailed code',
    description:
      'Validates the new password first, then consumes a valid `PASSWORD_RESET` code. On success it updates the password, sets `passwordChangedAt`, deletes all trusted devices, revokes refresh tokens, and sends a `passwordChanged` email in the background. Does not log the user in or set cookies.',
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: PASSWORD_UPDATED_MESSAGE,
    example: {},
  })
  @ApiStandardErrors(400, 429, 500, {
    400: {
      description: 'Validation failed or the reset code is invalid/expired',
      message: RESET_CODE_INVALID_MESSAGE,
      code: RESET_CODE_INVALID_CODE,
    },
    429: {
      description: 'Too many reset-password requests from this IP',
      message: RATE_LIMITED_MESSAGE,
      code: RATE_LIMITED_CODE,
      data: { code: RATE_LIMITED_CODE, retryAfterSeconds: 60 },
    },
  })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Req() request: Request,
  ) {
    await this.authService.resetPassword(dto, { ip: getClientIp(request) });
    return {};
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Session refreshed successfully')
  @ApiOperation({
    summary: 'Rotate the refresh token and issue new auth cookies',
    description:
      'Reads the HttpOnly `refresh_token` cookie, revokes it, and sets a new `refresh_token` and `access_token` cookie. Presenting a revoked token revokes the whole refresh-token family.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: LoginResponseDto,
    message: 'Session refreshed successfully',
    description:
      'Session refreshed. Sets new HttpOnly `access_token` and `refresh_token` cookies.',
    example: {
      user: {
        id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
        name: 'Ngabo Oreste',
        email: 'oreste@example.com',
        currency: 'RWF',
        countryCode: 'RW',
        dateFormat: 'DD_MM_YYYY',
        onboardingCompleted: true,
      },
    },
  })
  @ApiStandardErrors(401, 403, 500)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!isTrustedRequestOrigin(request, getCorsOrigins(this.configService))) {
      throw new ForbiddenException('Request origin is not allowed');
    }

    try {
      const rawToken = extractRefreshTokenFromRequest(request);
      if (!rawToken) {
        throw new UnauthorizedException(INVALID_REFRESH_TOKEN_MESSAGE);
      }

      const { user, accessToken, refreshToken } =
        await this.authService.refresh(rawToken);

      response.cookie(
        AUTH_COOKIE_NAME,
        accessToken,
        getAccessTokenCookieOptions(this.configService),
      );
      response.cookie(
        REFRESH_COOKIE_NAME,
        refreshToken,
        getRefreshTokenCookieOptions(this.configService),
      );

      return { user };
    } catch (error) {
      // A failed refresh leaves no usable session: clear both cookies.
      response.clearCookie(
        AUTH_COOKIE_NAME,
        getClearAccessTokenCookieOptions(this.configService),
      );
      response.clearCookie(
        REFRESH_COOKIE_NAME,
        getClearRefreshTokenCookieOptions(this.configService),
      );
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logged out successfully')
  @ApiOperation({
    summary: 'Revoke the refresh token and clear auth cookies',
    description:
      'Revokes the presented refresh-token family and clears the HttpOnly `access_token` and `refresh_token` cookies using the same paths and attributes used when they were set. Safe to call when already logged out. Access tokens stay stateless: a copied JWT remains valid until it expires, but it can no longer be renewed. Trusted devices are not removed by logout.',
  })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    message: 'Logged out successfully',
    description: 'Authentication cookie cleared.',
    example: {},
  })
  @ApiStandardErrors(403, 500)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!isTrustedRequestOrigin(request, getCorsOrigins(this.configService))) {
      throw new ForbiddenException('Request origin is not allowed');
    }

    await this.authService.logout(extractRefreshTokenFromRequest(request));

    response.clearCookie(
      AUTH_COOKIE_NAME,
      getClearAccessTokenCookieOptions(this.configService),
    );
    response.clearCookie(
      REFRESH_COOKIE_NAME,
      getClearRefreshTokenCookieOptions(this.configService),
    );

    return {};
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth(SWAGGER_COOKIE_AUTH)
  @ResponseMessage('Authenticated user retrieved successfully')
  @ApiOperation({ summary: 'Get the currently authenticated user' })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CurrentUserResponseDto,
    message: 'Authenticated user retrieved successfully',
    example: {
      user: {
        id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
        name: 'Ngabo Oreste',
        email: 'oreste@example.com',
        currency: 'RWF',
        countryCode: 'RW',
        dateFormat: 'DD_MM_YYYY',
        onboardingCompleted: true,
      },
    },
  })
  @ApiStandardErrors(401, 500)
  getCurrentUser(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }
}
