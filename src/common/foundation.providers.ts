import { Provider } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { AllExceptionsFilter } from './filters/all-exceptions.filter.js';
import { ResponseEnvelopeInterceptor } from './interceptors/response-envelope.interceptor.js';
import { createValidationPipe } from './validation/validation.config.js';

/**
 * Global request validation, success envelope and exception handling.
 * Shared by AppModule and the foundation e2e tests so both use identical wiring.
 */
export const APP_FOUNDATION_PROVIDERS: Provider[] = [
  { provide: APP_PIPE, useFactory: createValidationPipe },
  { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
  { provide: APP_FILTER, useClass: AllExceptionsFilter },
];
