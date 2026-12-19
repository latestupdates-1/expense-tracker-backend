import { Logger } from '@nestjs/common';
import type { EmailConfig } from '../email.types.js';
import { ConsoleEmailTransport } from './console-email.transport.js';
import { createEmailTransport } from './create-email-transport.js';
import { SmtpEmailTransport } from './smtp-email.transport.js';

describe('ConsoleEmailTransport', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('prints the full message, including codes, outside production', async () => {
    const transport = new ConsoleEmailTransport('development');
    const log = vi
      .spyOn(
        (transport as unknown as { logger: Logger }).logger,
        'log',
      )
      .mockImplementation(() => undefined);

    const result = await transport.send({
      from: 'My Finance <no-reply@example.com>',
      to: 'jane@example.com',
      subject: 'Your code',
      html: '<p>Your code is 482913</p>',
      text: 'Your code is 482913',
      headers: { 'Auto-Submitted': 'auto-generated' },
    });

    expect(result.messageId).toMatch(/^console-/);
    const output = log.mock.calls.flat().join('\n');
    expect(output).toContain('To: jane@example.com');
    expect(output).toContain('Subject: Your code');
    expect(output).toContain('Your code is 482913');
    expect(output).toContain('<p>Your code is 482913</p>');
    expect(output).toContain('Auto-Submitted: auto-generated');
  });

  it('refuses to run in production', () => {
    expect(() => new ConsoleEmailTransport('production')).toThrow(
      /not allowed when NODE_ENV=production/,
    );
  });

  it('is rejected by the transport factory in production', () => {
    const config: EmailConfig = {
      nodeEnv: 'production',
      transport: 'console',
      from: 'My Finance <no-reply@example.com>',
      appUrl: 'https://app.example.com',
      appName: 'My Finance',
      sendTimeoutMs: 10000,
    };

    expect(() => createEmailTransport(config)).toThrow(/production/);
  });

  it('selects the console transport outside production and SMTP when configured', () => {
    const base: EmailConfig = {
      nodeEnv: 'development',
      transport: 'console',
      from: 'My Finance <no-reply@example.com>',
      appUrl: 'http://localhost:3001',
      appName: 'My Finance',
      sendTimeoutMs: 10000,
    };

    expect(createEmailTransport(base)).toBeInstanceOf(ConsoleEmailTransport);

    const smtp = createEmailTransport({
      ...base,
      transport: 'smtp',
      smtp: {
        host: 'smtp.example.com',
        port: 465,
        secure: true,
        user: 'user@example.com',
        pass: 'secret',
      },
    });
    expect(smtp).toBeInstanceOf(SmtpEmailTransport);
    void (smtp as SmtpEmailTransport).close();
  });

  it('throws when SMTP transport is selected without SMTP settings', () => {
    const config: EmailConfig = {
      nodeEnv: 'production',
      transport: 'smtp',
      from: 'My Finance <no-reply@example.com>',
      appUrl: 'https://app.example.com',
      appName: 'My Finance',
      sendTimeoutMs: 10000,
    };

    expect(() => createEmailTransport(config)).toThrow(
      /SMTP configuration is missing/,
    );
  });
});
