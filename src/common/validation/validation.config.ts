import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ValidationError } from 'class-validator';

export interface ApiFieldError {
  field: string;
  message: string;
  /** Zero-based row index when the error belongs to an item in a bulk request. */
  index?: number;
}

/** Flattens class-validator errors (including nested DTOs) into field/message pairs. */
export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): ApiFieldError[] {
  const result: ApiFieldError[] = [];

  for (const error of errors) {
    const field = parentPath
      ? `${parentPath}.${error.property}`
      : (error.property ?? 'request');

    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        result.push({ field, message });
      }
    }

    if (error.children?.length) {
      result.push(...flattenValidationErrors(error.children, field));
    }
  }

  return result;
}

export function validationExceptionFromFieldErrors(
  fieldErrors: ApiFieldError[],
): BadRequestException {
  return new BadRequestException({
    message: 'Validation failed',
    errors: fieldErrors.length
      ? fieldErrors
      : [{ field: 'request', message: 'Invalid request data' }],
  });
}

export function validationExceptionFactory(
  errors: ValidationError[],
): BadRequestException {
  return validationExceptionFromFieldErrors(flattenValidationErrors(errors));
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: validationExceptionFactory,
  });
}
