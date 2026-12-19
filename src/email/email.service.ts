import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { isEmailAddress, extractEmailAddress } from './email.config.js';
import {
  EMAIL_BACKGROUND_RETRY_DELAYS_MS,
  EMAIL_CONFIG,
  EMAIL_TRANSPORT,
} from './email.constants.js';
import type {
  EmailConfig,
  EmailTransport,
  OutboundEmail,
  SendEmailInput,
  SendEmailResult,
} from './email.types.js';

const HEADER_INJECTION_PATTERN = /[\r\n\0]/;
const HEADER_NAME_PATTERN = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;
const AUTHENTICATION_SMTP_CODES = new Set([530, 534, 535, 538]);
const RECIPIENT_REJECTION_SMTP_CODES = new Set([550, 551, 553]);
const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNECTION',
  'ETIMEDOUT',
  'ESOCKET',
  'ECONNRESET',
  'EPIPE',
  'EDNS',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
]);

export interface EmailSendErrorOptions {
  code?: string;
  cause?: unknown;
}

/** Typed delivery failure with a hint for whether a retry may succeed. */
export class EmailSendError extends Error {
  readonly retryable: boolean;
  readonly code?: string;

  constructor(
    message: string,
    retryable: boolean,
    options: EmailSendErrorOptions = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'EmailSendError';
    this.retryable = retryable;
    this.code = options.code;
  }
}

/** `jane@gmail.com` -> `j***@gmail.com`. */
export function maskEmail(email: string | null | undefined): string {
  if (typeof email !== 'string' || !email.trim()) {
    return '***';
  }

  const address = extractEmailAddress(email);
  const at = address.lastIndexOf('@');
  if (at <= 0) {
    return '***';
  }

  return `${address.slice(0, 1)}***@${address.slice(at + 1)}`;
}

function isSingleRecipient(value: string): boolean {
  const address = extractEmailAddress(value);
  return !/[,;]/.test(address) && isEmailAddress(value);
}

function assertHeaderSafe(value: string, field: string): void {
  if (HEADER_INJECTION_PATTERN.test(value)) {
    throw new EmailSendError(
      `${field} contains an invalid line break or NUL character`,
      false,
      { code: 'INVALID_HEADER' },
    );
  }
}

function normalizeTemplateName(value: string | undefined): string {
  const cleaned = value?.trim().replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned || 'custom';
}

/** Classifies transport/SMTP failures into a typed, retry-aware error. */
export function classifyEmailSendError(error: unknown): EmailSendError {
  if (error instanceof EmailSendError) {
    return error;
  }

  const candidate =
    typeof error === 'object' && error !== null
      ? (error as {
          code?: unknown;
          responseCode?: unknown;
          message?: unknown;
        })
      : {};
  const code =
    typeof candidate.code === 'string' ? candidate.code : undefined;
  const responseCode =
    typeof candidate.responseCode === 'number'
      ? candidate.responseCode
      : undefined;
  const message =
    typeof candidate.message === 'string' && candidate.message.trim()
      ? candidate.message.trim()
      : 'Email delivery failed';

  if (
    code === 'EAUTH' ||
    (responseCode !== undefined &&
      AUTHENTICATION_SMTP_CODES.has(responseCode))
  ) {
    return new EmailSendError('Email authentication failed', false, {
      code: code ?? `SMTP_${responseCode}`,
      cause: error,
    });
  }

  if (
    responseCode !== undefined &&
    RECIPIENT_REJECTION_SMTP_CODES.has(responseCode)
  ) {
    return new EmailSendError('Email recipient was rejected', false, {
      code: code ?? `SMTP_${responseCode}`,
      cause: error,
    });
  }

  if (
    responseCode !== undefined &&
    responseCode >= 400 &&
    responseCode < 600
  ) {
    // 4xx codes are transient by definition. Other 5xx codes are retried a
    // small bounded number of times because providers also use them for
    // temporary policy and capacity failures.
    return new EmailSendError(message, true, {
      code: code ?? `SMTP_${responseCode}`,
      cause: error,
    });
  }

  if (code && RETRYABLE_NETWORK_CODES.has(code)) {
    return new EmailSendError(message, true, { code, cause: error });
  }

  // Invalid envelopes and unknown failures are not retried: retrying a
  // permanent failure only delays the final log entry.
  return new EmailSendError(message, false, { code, cause: error });
}

@Injectable()
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    @Inject(EMAIL_CONFIG) private readonly config: EmailConfig,
    @Inject(EMAIL_TRANSPORT) private readonly transport: EmailTransport,
  ) {}

  /**
   * Sends one email and waits for the provider result. Use this for
   * interactive messages such as sign-in or password-reset codes.
   */
  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    const startedAt = Date.now();
    const templateName = normalizeTemplateName(input.templateName);

    try {
      const outbound = this.buildOutbound(input);
      const result = await this.deliverAttempt(outbound);
      this.logOutcome('sent', input.to, templateName, startedAt, result.messageId);
      return result;
    } catch (error) {
      const sendError =
        error instanceof EmailSendError
          ? error
          : classifyEmailSendError(error);
      this.logOutcome(
        sendError.retryable ? 'retryable_error' : 'failed',
        input.to,
        templateName,
        startedAt,
      );
      throw sendError;
    }
  }

  /**
   * Fire-and-forget delivery for non-interactive email. Retries retryable
   * failures up to three times with backoff, logs the final outcome, and never
   * throws into the caller. Pending work is in-process only and is lost if the
   * process restarts before delivery.
   */
  sendEmailInBackground(input: SendEmailInput): void {
    void this.deliverInBackground(input).catch(() => {
      // deliverInBackground already logs; this is the last line of defence so
      // a fire-and-forget email can never produce an unhandled rejection.
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.config.nodeEnv !== 'production' || this.config.transport !== 'smtp') {
      return;
    }
    if (!this.transport.verify) {
      return;
    }

    try {
      await this.withTimeout(
        this.transport.verify(),
        this.config.sendTimeoutMs,
      );
      this.logger.log('SMTP connection verified');
    } catch {
      // The provider may be temporarily unavailable. Keep the API running;
      // individual sends still report their own outcome.
      this.logger.warn(
        'SMTP connection verification failed; the server will start and email delivery will be attempted when messages are sent',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.transport.close?.();
    } catch {
      this.logger.warn('Email transport could not be closed cleanly');
    }
  }

  private async deliverInBackground(input: SendEmailInput): Promise<void> {
    const startedAt = Date.now();
    const templateName = normalizeTemplateName(input.templateName);

    let outbound: OutboundEmail;
    try {
      // Invalid recipients or headers are permanent: log once and give up
      // without scheduling pointless retries.
      outbound = this.buildOutbound(input);
    } catch {
      this.logOutcome('failed', input.to, templateName, startedAt);
      return;
    }

    const maxRetries = EMAIL_BACKGROUND_RETRY_DELAYS_MS.length;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const result = await this.deliverAttempt(outbound);
        this.logOutcome(
          'sent',
          input.to,
          templateName,
          startedAt,
          result.messageId,
        );
        return;
      } catch (error) {
        const sendError =
          error instanceof EmailSendError
            ? error
            : classifyEmailSendError(error);

        if (!sendError.retryable || attempt === maxRetries) {
          this.logOutcome('failed', input.to, templateName, startedAt);
          return;
        }

        this.logOutcome('retry_scheduled', input.to, templateName, startedAt);
        await this.wait(EMAIL_BACKGROUND_RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  /** One transport attempt with the configured timeout and typed errors. */
  private async deliverAttempt(
    outbound: OutboundEmail,
  ): Promise<SendEmailResult> {
    try {
      return await this.withTimeout(
        this.transport.send(outbound),
        this.config.sendTimeoutMs,
      );
    } catch (error) {
      throw error instanceof EmailSendError
        ? error
        : classifyEmailSendError(error);
    }
  }

  private buildOutbound(input: SendEmailInput): OutboundEmail {
    const to = input.to?.trim();
    if (!to || !isSingleRecipient(to)) {
      throw new EmailSendError('Recipient email address is invalid', false, {
        code: 'INVALID_RECIPIENT',
      });
    }
    assertHeaderSafe(to, 'Recipient');

    const subject = input.subject?.trim();
    if (!subject) {
      throw new EmailSendError('Email subject is required', false, {
        code: 'INVALID_SUBJECT',
      });
    }
    assertHeaderSafe(subject, 'Subject');

    if (typeof input.html !== 'string' || !input.html.trim()) {
      throw new EmailSendError('Email HTML body is required', false, {
        code: 'INVALID_BODY',
      });
    }
    if (typeof input.text !== 'string' || !input.text.trim()) {
      throw new EmailSendError('Email text body is required', false, {
        code: 'INVALID_BODY',
      });
    }

    const from = this.config.from.trim();
    if (!isEmailAddress(from)) {
      throw new EmailSendError('Sender email address is invalid', false, {
        code: 'INVALID_SENDER',
      });
    }
    assertHeaderSafe(from, 'Sender');

    const replyTo = this.config.replyTo?.trim();
    if (replyTo) {
      if (!isEmailAddress(replyTo)) {
        throw new EmailSendError('Reply-to email address is invalid', false, {
          code: 'INVALID_REPLY_TO',
        });
      }
      assertHeaderSafe(replyTo, 'Reply-To');
    }

    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(input.headers ?? {})) {
      if (!HEADER_NAME_PATTERN.test(name)) {
        throw new EmailSendError('Email header name is invalid', false, {
          code: 'INVALID_HEADER',
        });
      }
      if (typeof value !== 'string') {
        throw new EmailSendError('Email header value must be a string', false, {
          code: 'INVALID_HEADER',
        });
      }
      assertHeaderSafe(value, `Header ${name}`);
      headers[name] = value;
    }

    return {
      from,
      to,
      subject,
      html: input.html,
      text: input.text,
      ...(replyTo ? { replyTo } : {}),
      headers: {
        ...headers,
        'Auto-Submitted': 'auto-generated',
      },
    };
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new EmailSendError('Email send timed out', true, {
                code: 'ETIMEDOUT',
              }),
            );
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private wait(delayMs: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
  }

  private logOutcome(
    outcome: string,
    to: string,
    templateName: string,
    startedAt: number,
    messageId?: string,
  ): void {
    const fields = [
      `to=${maskEmail(to)}`,
      `template=${templateName}`,
      `outcome=${outcome}`,
      ...(messageId ? [`messageId=${messageId}`] : []),
      `durationMs=${Date.now() - startedAt}`,
    ];
    const message = `Email ${fields.join(' ')}`;

    if (outcome === 'failed') {
      this.logger.error(message);
    } else if (outcome === 'retry_scheduled' || outcome === 'retryable_error') {
      this.logger.warn(message);
    } else {
      this.logger.log(message);
    }
  }
}
