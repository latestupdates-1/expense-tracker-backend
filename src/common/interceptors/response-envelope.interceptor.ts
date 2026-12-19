import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  RESPONSE_MESSAGE_KEY,
  type ResponseMessageFactory,
} from '../decorators/response-message.decorator.js';

export const DEFAULT_SUCCESS_MESSAGE = 'Request completed successfully';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<{
      statusCode?: number;
      headersSent?: boolean;
    }>();
    const messageMetadata = this.reflector.getAllAndOverride<
      string | ResponseMessageFactory
    >(RESPONSE_MESSAGE_KEY, [context.getHandler(), context.getClass()]);

    return next.handle().pipe(
      map((data: unknown) => {
        // 204 responses and handlers that write to the response directly
        // must not be wrapped.
        if (response.headersSent || response.statusCode === 204) {
          return undefined;
        }

        const message =
          typeof messageMetadata === 'function'
            ? messageMetadata(data)
            : (messageMetadata ?? DEFAULT_SUCCESS_MESSAGE);

        return {
          success: true,
          message,
          data: data ?? null,
        };
      }),
    );
  }
}
