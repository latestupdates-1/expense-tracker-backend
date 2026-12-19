import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  EmailTransport,
  OutboundEmail,
  SendEmailResult,
} from '../email.types.js';

/**
 * Development/test transport. It prints the complete message, including any
 * verification code, so local flows can be exercised without SMTP. It refuses
 * to be constructed in production.
 */
export class ConsoleEmailTransport implements EmailTransport {
  readonly name = 'console';
  private readonly logger = new Logger(ConsoleEmailTransport.name);

  constructor(nodeEnv: string) {
    if (nodeEnv === 'production') {
      throw new Error(
        'Console email transport is not allowed when NODE_ENV=production. Configure EMAIL_TRANSPORT=smtp.',
      );
    }
  }

  async send(message: OutboundEmail): Promise<SendEmailResult> {
    const headerLines = [
      `From: ${message.from}`,
      `To: ${message.to}`,
      ...(message.replyTo ? [`Reply-To: ${message.replyTo}`] : []),
      `Subject: ${message.subject}`,
      ...Object.entries(message.headers ?? {}).map(
        ([name, value]) => `${name}: ${value}`,
      ),
    ];
    const messageId = `console-${randomUUID()}`;

    this.logger.log(
      [
        '--- Email (console transport) ---',
        ...headerLines,
        '',
        message.text,
        '',
        '--- HTML ---',
        message.html,
        '--- End email ---',
      ].join('\n'),
    );

    return { messageId };
  }

  async verify(): Promise<void> {
    // Nothing to verify for the in-process console transport.
  }

  async close(): Promise<void> {
    // Nothing to close.
  }
}
