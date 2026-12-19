/** Supported email delivery transports. */
export type EmailTransportKind = 'smtp' | 'console';

export interface SmtpEmailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface EmailConfig {
  /** Runtime environment used for production-only safety checks. */
  nodeEnv: string;
  transport: EmailTransportKind;
  from: string;
  replyTo?: string;
  /** Frontend base URL used to build links; never has a trailing slash. */
  appUrl: string;
  appName: string;
  sendTimeoutMs: number;
  smtp?: SmtpEmailConfig;
}

export interface OutboundEmail {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Optional template name used only for structured logs. */
  templateName?: string;
  headers?: Record<string, string>;
}

export interface SendEmailResult {
  messageId: string;
}

/**
 * Minimal provider boundary. Swapping SMTP for another provider only requires
 * another implementation of this interface and a factory branch.
 */
export interface EmailTransport {
  readonly name: string;
  send(message: OutboundEmail): Promise<SendEmailResult>;
  verify?(): Promise<void>;
  close?(): Promise<void>;
}
