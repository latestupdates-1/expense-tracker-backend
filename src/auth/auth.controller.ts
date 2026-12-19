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
  INVALID_REFRESH_TOKEN_MESSAGE,
  REFRESH_COOKIE_NAME,
} from './auth.constants.js';
import {
  extractRefreshTokenFromRequest,
  getAccessTokenCookieOptions,
  getClearAccessTokenCookieOptions,
  getClearRefreshTokenCookieOptions,
  getRefreshTokenCookieOptions,
} from './auth-cookie.js';
import { AuthService } from './auth.service.js';
import type { AuthenticatedUser } from './auth.types.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { CurrentUserResponseDto } from './dto/current-user-response.dto.js';
import { LoginResponseDto } from './dto/login-response.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterResponseDto } from './dto/register-response.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { isTrustedRequestOrigin } from './request-origin.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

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
  @ResponseMessage('Login successful')
  @ApiOperation({
    summary: 'Log in and set the HttpOnly access token cookie',
  })
  @ApiBody({ type: LoginDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: LoginResponseDto,
    message: 'Login successful',
    description:
      'Login successful. Sets the HttpOnly `access_token` cookie; the token is not returned in the JSON body.',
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
  @ApiStandardErrors(400, 500)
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
    @Res({ passthrough: true }) response: Response,
  ) {
    const { user, accessToken, refreshToken } =
      await this.authService.login(dto);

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
      'Revokes the presented refresh-token family and clears the HttpOnly `access_token` and `refresh_token` cookies using the same paths and attributes used when they were set. Safe to call when already logged out. Access tokens stay stateless: a copied JWT remains valid until it expires, but it can no longer be renewed.',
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
