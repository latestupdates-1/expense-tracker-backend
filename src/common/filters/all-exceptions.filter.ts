import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Prisma } from '../../generated/prisma/client.js';
import { ApiFieldError } from '../validation/validation.config.js';

interface ApiErrorBody {
  success: false;
  message: string;
  errors?: ApiFieldError[];
  code?: string;
  data?: Record<string, unknown>;
}

interface ResolvedError {
  status: number;
  body: ApiErrorBody;
  headers?: Record<string, string>;
}

interface HttpErrorPayload {
  message?: string | string[];
  errors?: unknown;
  code?: unknown;
  data?: unknown;
  retryAfterSeconds?: unknown;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const context = host.switchToHttp();
    const request = context.getRequest<{ method?: string; url?: string }>();
    const response = context.getResponse();

    const { status, body, headers } = this.resolveException(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const detail =
        exception instanceof Error
          ? (exception.stack ?? exception.message)
          : String(exception);
      this.logger.error(
        `${request?.method ?? 'REQUEST'} ${request?.url ?? ''} -> ${status}`,
        detail,
      );
    }

    if (!httpAdapter.isHeadersSent(response)) {
      for (const [name, value] of Object.entries(headers ?? {})) {
        httpAdapter.setHeader(response, name, value);
      }
      httpAdapter.reply(response, body, status);
    }
  }

  private resolveException(exception: unknown): ResolvedError {
    if (exception instanceof HttpException) {
      return this.fromHttpException(exception);
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.fromPrismaKnownError(exception);
    }

    // Unknown errors, Prisma validation/initialization failures, etc.:
    // log server-side and return a generic message to the client.
    return this.error(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'Internal server error',
    );
  }

  private fromHttpException(exception: HttpException): ResolvedError {
    const status = exception.getStatus();
    const fallback = this.defaultMessageForStatus(status);
    const response = exception.getResponse();

    if (typeof response === 'string') {
      return this.error(status, response || fallback);
    }

    const payload = response as HttpErrorPayload;
    const rawMessage = payload?.message;
    const rawData =
      typeof payload?.data === 'object' &&
      payload.data !== null &&
      !Array.isArray(payload.data)
        ? { ...(payload.data as Record<string, unknown>) }
        : undefined;
    const code =
      typeof payload?.code === 'string' && payload.code.trim().length > 0
        ? payload.code
        : typeof rawData?.code === 'string' && rawData.code.trim().length > 0
          ? rawData.code
          : undefined;
    const retryAfterSeconds = this.readRetryAfterSeconds(
      payload?.retryAfterSeconds ?? rawData?.retryAfterSeconds,
    );
    let data = rawData;
    if (data) {
      if (code && data.code === undefined) {
        data.code = code;
      }
      if (
        retryAfterSeconds !== undefined &&
        data.retryAfterSeconds === undefined
      ) {
        data.retryAfterSeconds = retryAfterSeconds;
      }
    }
    const headers =
      retryAfterSeconds !== undefined
        ? { 'Retry-After': String(retryAfterSeconds) }
        : undefined;
    let message = fallback;
    let errors: ApiFieldError[] | undefined;

    if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
      message = rawMessage;
    } else if (Array.isArray(rawMessage) && rawMessage.length > 0) {
      message =
        status === HttpStatus.BAD_REQUEST ? 'Validation failed' : fallback;
      errors = rawMessage.map((item) => ({
        field: 'request',
        message: String(item),
      }));
    }

    if (Array.isArray(payload?.errors)) {
      const explicitErrors = payload.errors.filter(
        (item): item is ApiFieldError =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as ApiFieldError).field === 'string' &&
          typeof (item as ApiFieldError).message === 'string',
      );
      if (explicitErrors.length > 0) {
        errors = explicitErrors;
      }
    }

    if (errors?.length) {
      return {
        status,
        body: {
          success: false,
          message,
          errors,
          ...(code ? { code } : {}),
          ...(data ? { data } : {}),
        },
        ...(headers ? { headers } : {}),
      };
    }

    return this.error(status, message, code, data, headers);
  }

  private readRetryAfterSeconds(value: unknown): number | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      return undefined;
    }
    return Math.max(1, Math.ceil(value));
  }

  private fromPrismaKnownError(
    error: Prisma.PrismaClientKnownRequestError,
  ): ResolvedError {
    switch (error.code) {
      case 'P2002':
        return this.error(HttpStatus.CONFLICT, 'Resource already exists');
      case 'P2025':
        return this.error(HttpStatus.NOT_FOUND, 'Resource not found');
      case 'P2000':
      case 'P2003':
      case 'P2004':
      case 'P2011':
      case 'P2023':
        return this.error(HttpStatus.BAD_REQUEST, 'Invalid request data');
      default:
        return this.error(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'Internal server error',
        );
    }
  }

  private error(
    status: number,
    message: string,
    code?: string,
    data?: Record<string, unknown>,
    headers?: Record<string, string>,
  ): ResolvedError {
    return {
      status,
      body: {
        success: false,
        message,
        ...(code ? { code } : {}),
        ...(data ? { data } : {}),
      },
      ...(headers ? { headers } : {}),
    };
  }

  private defaultMessageForStatus(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'Bad request';
      case HttpStatus.UNAUTHORIZED:
        return 'Authentication required';
      case HttpStatus.FORBIDDEN:
        return 'Forbidden';
      case HttpStatus.NOT_FOUND:
        return 'Resource not found';
      case HttpStatus.CONFLICT:
        return 'Conflict';
      case HttpStatus.INTERNAL_SERVER_ERROR:
        return 'Internal server error';
      default:
        return status >= HttpStatus.INTERNAL_SERVER_ERROR
          ? 'Internal server error'
          : 'Request failed';
    }
  }
}
