import { SetMetadata } from '@nestjs/common';

export const RESPONSE_MESSAGE_KEY = 'responseMessage';

export type ResponseMessageFactory = (data: unknown) => string;

/**
 * Overrides the success message used by ResponseEnvelopeInterceptor.
 *
 * A string is used as-is. A function receives the handler's response data and
 * returns the message, which allows messages that depend on the result (for
 * example a bulk-create count) without bypassing the shared envelope.
 */
export const ResponseMessage = (
  message: string | ResponseMessageFactory,
) => SetMetadata(RESPONSE_MESSAGE_KEY, message);
