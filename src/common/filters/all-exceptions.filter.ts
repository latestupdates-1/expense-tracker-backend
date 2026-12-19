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
}

interface ResolvedError {
  status: number;
  body: ApiErrorBody;
}

interface HttpErrorPayload {
  message?: string | string[];
  errors?: unknown;
  code?: unknown;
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

    const { status, body } = this.resolveException(exception);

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
    const code =
      typeof payload?.code === 'string' && payload.code.trim().length > 0
        ? payload.code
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
        },
      };
    }

    return this.error(status, message, code);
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
  ): ResolvedError {
    return {
      status,
      body: {
        success: false,
        message,
        ...(code ? { code } : {}),
      },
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
