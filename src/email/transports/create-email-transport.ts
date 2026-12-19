import type { EmailConfig, EmailTransport } from '../email.types.js';
import { ConsoleEmailTransport } from './console-email.transport.js';
import { SmtpEmailTransport } from './smtp-email.transport.js';

export function createEmailTransport(config: EmailConfig): EmailTransport {
  if (config.transport === 'console') {
    return new ConsoleEmailTransport(config.nodeEnv);
  }

  if (!config.smtp) {
    throw new Error(
      'SMTP configuration is missing while EMAIL_TRANSPORT=smtp',
    );
  }

  return new SmtpEmailTransport(config.smtp, config.sendTimeoutMs);
}
