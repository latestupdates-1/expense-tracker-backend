import { applyDecorators, HttpStatus, Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import {
  ApiErrorItemDto,
  ApiErrorResponseDto,
  ApiSuccessResponseDto,
} from '../dto/api-response.dto.js';

export type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 500;

interface ApiErrorExample {
  description: string;
  message: string;
  errors?: Array<{ field: string; message: string }>;
}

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
  500: {
    description: 'Unexpected server error',
    message: 'Internal server error',
  },
};

export interface ApiSuccessResponseOptions {
  status?: HttpStatus.OK | HttpStatus.CREATED;
  description?: string;
  message?: string;
  /** Concrete DTO for the `data` payload. Omit when the payload is not typed yet. */
  type?: Type<unknown>;
  isArray?: boolean;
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
            data: isArray ? [] : {},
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
 */
export function ApiStandardErrors(...statuses: ApiErrorStatus[]) {
  return applyDecorators(
    ApiExtraModels(ApiErrorResponseDto, ApiErrorItemDto),
    ...statuses.map((status) => {
      const { description, message, errors } = API_ERROR_EXAMPLES[status];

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
            },
          },
        },
      });
    }),
  );
}
