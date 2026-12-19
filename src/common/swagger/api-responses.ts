import { applyDecorators, HttpStatus, Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import {
  ApiErrorItemDto,
  ApiErrorResponseDto,
  ApiSuccessResponseDto,
} from '../dto/api-response.dto.js';

export type ApiErrorStatus =
  | 400
  | 401
  | 403
  | 404
  | 409
  | 422
  | 429
  | 500
  | 503;

interface ApiErrorExample {
  description: string;
  message: string;
  errors?: Array<{ index?: number; field: string; message: string }>;
  code?: string;
  data?: Record<string, unknown>;
}

export type ApiErrorExampleOverride = Partial<ApiErrorExample>;
export type ApiStandardErrorOverrides = Partial<
  Record<ApiErrorStatus, ApiErrorExampleOverride>
>;

export const API_ERROR_EXAMPLES: Record<ApiErrorStatus, ApiErrorExample> = {
  400: {
    description: 'Validation failed or the request is invalid',
    message: 'Validation failed',
    errors: [
      {
        field: 'email',
        message: 'Please provide a valid email address',
      },
    ],
  },
  401: {
    description: 'Authentication is required or credentials are invalid',
    message: 'Authentication required',
  },
  403: {
    description: 'Authenticated user is not allowed to perform this action',
    message: 'Forbidden',
  },
  404: {
    description: 'Requested resource was not found',
    message: 'Resource not found',
  },
  409: {
    description: 'Resource conflicts with existing data',
    message: 'Resource already exists',
  },
  422: {
    description: 'The request is valid but cannot be processed',
    message: 'Unprocessable request',
    code: 'UNPROCESSABLE_REQUEST',
  },
  429: {
    description: 'Too many requests',
    message: 'Too many requests',
    code: 'TOO_MANY_REQUESTS',
  },
  500: {
    description: 'Unexpected server error',
    message: 'Internal server error',
  },
  503: {
    description: 'Email delivery is temporarily unavailable',
    message:
      "We couldn't send your verification code. Please try again in a moment.",
    code: 'EMAIL_SEND_FAILED',
  },
};

export interface ApiSuccessResponseOptions {
  status?: HttpStatus.OK | HttpStatus.CREATED;
  description?: string;
  message?: string;
  /** Concrete DTO for the `data` payload. Omit when the payload is not typed yet. */
  type?: Type<unknown>;
  isArray?: boolean;
  /** Example value for the `data` payload (documentation only). */
  example?: unknown;
}

export function ApiSuccessResponse(options: ApiSuccessResponseOptions = {}) {
  const { status = HttpStatus.OK, type, isArray = false } = options;
  const defaultMessage =
    status === HttpStatus.CREATED
      ? 'Resource created successfully'
      : 'Request completed successfully';
  const description = options.description ?? defaultMessage;
  const message = options.message ?? defaultMessage;

  const schema = type
    ? {
        allOf: [
          { $ref: getSchemaPath(ApiSuccessResponseDto) },
          {
            type: 'object',
            properties: {
              data: isArray
                ? { type: 'array', items: { $ref: getSchemaPath(type) } }
                : { $ref: getSchemaPath(type) },
            },
          },
        ],
      }
    : { $ref: getSchemaPath(ApiSuccessResponseDto) };

  return applyDecorators(
    ApiExtraModels(
      ...(type ? [type, ApiSuccessResponseDto] : [ApiSuccessResponseDto]),
    ),
    ApiResponse({
      status,
      description,
      content: {
        'application/json': {
          schema,
          example: {
            success: true,
            message,
            data: options.example ?? (isArray ? [] : {}),
          },
        },
      },
    }),
  );
}

export function ApiNoContent(
  description = 'Request completed successfully with no response body',
) {
  return applyDecorators(
    ApiResponse({ status: HttpStatus.NO_CONTENT, description }),
  );
}

/**
 * Documents one or more standard error responses using the shared error envelope.
 * Example: `@ApiStandardErrors(400, 401, 404, 500)`.
 *
 * An optional overrides object can customize the description, message or
 * validation errors example for a specific route without changing the shared
 * defaults:
 * `@ApiStandardErrors(400, 404, { 404: { message: 'Transaction not found' } })`.
 */
export function ApiStandardErrors(
  ...args: Array<ApiErrorStatus | ApiStandardErrorOverrides>
) {
  const overrides = args.find(
    (arg): arg is ApiStandardErrorOverrides =>
      typeof arg === 'object' && arg !== null,
  );
  const statuses = args.filter(
    (arg): arg is ApiErrorStatus => typeof arg === 'number',
  );

  return applyDecorators(
    ApiExtraModels(ApiErrorResponseDto, ApiErrorItemDto),
    ...statuses.map((status) => {
      const base = API_ERROR_EXAMPLES[status];
      const override = overrides?.[status];
      const description = override?.description ?? base.description;
      const message = override?.message ?? base.message;
      const errors = override?.errors ?? base.errors;
      const code = override?.code ?? base.code;
      const data = override?.data ?? base.data;

      return ApiResponse({
        status,
        description,
        content: {
          'application/json': {
            schema: { $ref: getSchemaPath(ApiErrorResponseDto) },
            example: {
              success: false,
              message,
              ...(errors ? { errors } : {}),
              ...(code ? { code } : {}),
              ...(data ? { data } : {}),
            },
          },
        },
      });
    }),
  );
}
