import nodemailer from 'nodemailer';
import type {
  EmailTransport,
  OutboundEmail,
  SendEmailResult,
  SmtpEmailConfig,
} from '../email.types.js';

/** SMTP transport backed by nodemailer. */
export class SmtpEmailTransport implements EmailTransport {
  readonly name = 'smtp';
  private readonly transporter: ReturnType<typeof nodemailer.createTransport>;

  constructor(config: SmtpEmailConfig, timeoutMs: number) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: timeoutMs,
      greetingTimeout: timeoutMs,
      socketTimeout: timeoutMs,
      // Emails are rendered from local templates only; never allow a message
      // field to read files or fetch URLs.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(message: OutboundEmail): Promise<SendEmailResult> {
    const info = await this.transporter.sendMail({
      from: message.from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      headers: message.headers,
    });

    return {
      messageId: typeof info.messageId === 'string' ? info.messageId : '',
    };
  }

  async verify(): Promise<void> {
    await this.transporter.verify();
  }

  async close(): Promise<void> {
    this.transporter.close();
  }
}
