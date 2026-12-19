import { Logger } from '@nestjs/common';
import {
  classifyEmailSendError,
  EmailSendError,
  EmailService,
  maskEmail,
} from './email.service.js';
import type {
  EmailConfig,
  EmailTransport,
  OutboundEmail,
  SendEmailInput,
} from './email.types.js';

const baseConfig: EmailConfig = {
  nodeEnv: 'test',
  transport: 'console',
  from: 'My Finance <no-reply@example.com>',
  replyTo: 'support@example.com',
  appUrl: 'http://localhost:3001',
  appName: 'My Finance',
  sendTimeoutMs: 100,
};

const baseInput: SendEmailInput = {
  to: 'jane.doe@example.com',
  subject: 'Your code',
  html: '<p>Your code is 482913</p>',
  text: 'Your code is 482913',
  templateName: 'loginCode',
};

interface TestTransport {
  name: string;
  send: ReturnType<typeof vi.fn>;
  verify: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function createTransport(overrides: Partial<TestTransport> = {}): TestTransport {
  return {
    name: 'mock',
    send: vi.fn().mockResolvedValue({ messageId: '<msg-1@example.com>' }),
    verify: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function createService(
  transport: TestTransport = createTransport(),
  configOverrides: Partial<EmailConfig> = {},
) {
  const config = { ...baseConfig, ...configOverrides };
  const service = new EmailService(config, transport as unknown as EmailTransport);
  const logger = (service as unknown as { logger: Logger }).logger;
  const log = vi.spyOn(logger, 'log').mockImplementation(() => undefined);
  const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
  const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  const wait = vi
    .spyOn(
      service as unknown as { wait: (delayMs: number) => Promise<void> },
      'wait',
    )
    .mockResolvedValue(undefined);
  return { service, transport, logger, log, warn, error, wait };
}

interface MockLogger {
  mock: { calls: unknown[][] };
}

function loggedText(
  log: MockLogger,
  warn: MockLogger,
  error: MockLogger,
): string {
  return [...log.mock.calls, ...warn.mock.calls, ...error.mock.calls]
    .flat()
    .join(' ');
}

describe('EmailService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('sendEmail', () => {
    it('awaits the transport and passes both HTML and text with Auto-Submitted', async () => {
      const { service, transport } = createService();

      const result = await service.sendEmail({
        ...baseInput,
        headers: { 'X-Custom': 'yes' },
      });

      expect(result).toEqual({ messageId: '<msg-1@example.com>' });
      expect(transport.send).toHaveBeenCalledTimes(1);
      const outbound = transport.send.mock.calls[0][0] as OutboundEmail;
      expect(outbound).toMatchObject({
        from: baseConfig.from,
        to: baseInput.to,
        subject: baseInput.subject,
        html: baseInput.html,
        text: baseInput.text,
        replyTo: baseConfig.replyTo,
      });
      expect(outbound.headers).toEqual({
        'X-Custom': 'yes',
        'Auto-Submitted': 'auto-generated',
      });
    });

    it.each([
      'not-an-email',
      'a@b',
      'a b@example.com',
      'a@example.com, b@example.com',
      'a@example.com; b@example.com',
      'a@example.com\r\nBcc: attacker@example.com',
    ])('rejects invalid recipient %s as non-retryable without sending', async (to) => {
      const { service, transport } = createService();

      await expect(service.sendEmail({ ...baseInput, to })).rejects.toMatchObject({
        name: 'EmailSendError',
        retryable: false,
      });
      expect(transport.send).not.toHaveBeenCalled();
    });

    it('rejects CR/LF header injection in subject and custom headers', async () => {
      const { service, transport } = createService();

      await expect(
        service.sendEmail({
          ...baseInput,
          subject: 'Hello\r\nBcc: attacker@example.com',
        }),
      ).rejects.toMatchObject({
        retryable: false,
        code: 'INVALID_HEADER',
      });

      await expect(
        service.sendEmail({
          ...baseInput,
          headers: { 'X-Test': 'value\nX-Injected: 1' },
        }),
      ).rejects.toMatchObject({
        retryable: false,
        code: 'INVALID_HEADER',
      });

      await expect(
        service.sendEmail({
          ...baseInput,
          headers: { 'Bad Header': 'value' },
        }),
      ).rejects.toMatchObject({
        retryable: false,
        code: 'INVALID_HEADER',
      });

      expect(transport.send).not.toHaveBeenCalled();
    });

    it('rejects an invalid configured sender', async () => {
      const { service, transport } = createService(createTransport(), {
        from: 'not-an-email',
      });

      await expect(service.sendEmail(baseInput)).rejects.toMatchObject({
        retryable: false,
        code: 'INVALID_SENDER',
      });
      expect(transport.send).not.toHaveBeenCalled();
    });

    it('wraps transport failures in a typed EmailSendError with retryability', async () => {
      const { service, transport } = createService();
      transport.send.mockRejectedValue(
        Object.assign(new Error('connection dropped'), {
          code: 'ECONNRESET',
        }),
      );

      const error = await service
        .sendEmail(baseInput)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(EmailSendError);
      expect(error).toMatchObject({ retryable: true, code: 'ECONNRESET' });
    });

    it('enforces the configured timeout and marks it retryable', async () => {
      const transport = createTransport({
        send: vi.fn().mockReturnValue(new Promise(() => undefined)),
      });
      const { service } = createService(transport, { sendTimeoutMs: 15 });

      const error = await service
        .sendEmail(baseInput)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(EmailSendError);
      expect(error).toMatchObject({ retryable: true, code: 'ETIMEDOUT' });
    });
  });

  describe('error classification', () => {
    it('classifies network, timeout and 4xx/5xx SMTP failures as retryable', () => {
      expect(
        classifyEmailSendError(
          Object.assign(new Error('reset'), { code: 'ECONNRESET' }),
        ),
      ).toMatchObject({ retryable: true, code: 'ECONNRESET' });
      expect(
        classifyEmailSendError(
          Object.assign(new Error('connect'), { code: 'ECONNECTION' }),
        ),
      ).toMatchObject({ retryable: true, code: 'ECONNECTION' });
      expect(
        classifyEmailSendError(Object.assign(new Error('421'), { responseCode: 421 })),
      ).toMatchObject({ retryable: true, code: 'SMTP_421' });
      expect(
        classifyEmailSendError(Object.assign(new Error('451'), { responseCode: 451 })),
      ).toMatchObject({ retryable: true, code: 'SMTP_451' });
      expect(
        classifyEmailSendError(Object.assign(new Error('554'), { responseCode: 554 })),
      ).toMatchObject({ retryable: true, code: 'SMTP_554' });
    });

    it('classifies authentication and rejected-recipient failures as non-retryable', () => {
      expect(
        classifyEmailSendError(
          Object.assign(new Error('auth'), { code: 'EAUTH', responseCode: 535 }),
        ),
      ).toMatchObject({ retryable: false });
      expect(
        classifyEmailSendError(
          Object.assign(new Error('auth'), { responseCode: 530 }),
        ),
      ).toMatchObject({ retryable: false });
      expect(
        classifyEmailSendError(
          Object.assign(new Error('no such user'), { responseCode: 550 }),
        ),
      ).toMatchObject({ retryable: false });
      expect(
        classifyEmailSendError(
          Object.assign(new Error('mailbox unavailable'), { responseCode: 551 }),
        ),
      ).toMatchObject({ retryable: false });
      expect(classifyEmailSendError(new Error('unknown'))).toMatchObject({
        retryable: false,
      });
    });
  });

  describe('logging and redaction', () => {
    it('logs only masked recipient, template, outcome, message id and duration', async () => {
      const { service, log, warn, error } = createService();

      await service.sendEmail(baseInput);

      const messages = loggedText(log, warn, error);
      expect(messages).toContain('to=j***@example.com');
      expect(messages).toContain('template=loginCode');
      expect(messages).toContain('outcome=sent');
      expect(messages).toContain('messageId=<msg-1@example.com>');
      expect(messages).toContain('durationMs=');
      expect(messages).not.toContain('jane.doe@example.com');
      expect(messages).not.toContain('482913');
      expect(messages).not.toContain('Your code');
      expect(messages).not.toContain('<p>');
    });

    it('does not log body content or codes when sending fails', async () => {
      const { service, transport, log, warn, error } = createService();
      transport.send.mockRejectedValue(
        new Error('delivery failed while sending 482913 to jane.doe@example.com'),
      );

      await expect(service.sendEmail(baseInput)).rejects.toBeInstanceOf(
        EmailSendError,
      );

      const messages = loggedText(log, warn, error);
      expect(messages).toContain('to=j***@example.com');
      expect(messages).toContain('template=loginCode');
      expect(messages).toContain('outcome=failed');
      expect(messages).not.toContain('482913');
      expect(messages).not.toContain('jane.doe');
      expect(messages).not.toContain('delivery failed');
    });

    it('masks recipient addresses', () => {
      expect(maskEmail('jane@gmail.com')).toBe('j***@gmail.com');
      expect(maskEmail('Jane <jane@gmail.com>')).toBe('j***@gmail.com');
      expect(maskEmail('invalid')).toBe('***');
      expect(maskEmail('')).toBe('***');
      expect(maskEmail(undefined)).toBe('***');
    });
  });

  describe('sendEmailInBackground', () => {
    it('retries retryable errors with the configured backoff and then succeeds', async () => {
      const { service, transport, wait } = createService();
      transport.send
        .mockRejectedValueOnce(
          Object.assign(new Error('reset'), { code: 'ECONNRESET' }),
        )
        .mockRejectedValueOnce(
          Object.assign(new Error('socket'), { code: 'ESOCKET' }),
        )
        .mockResolvedValue({ messageId: '<ok-2@example.com>' });

      expect(() =>
        service.sendEmailInBackground({ ...baseInput, templateName: 'welcome' }),
      ).not.toThrow();

      await vi.waitFor(() => {
        expect(transport.send).toHaveBeenCalledTimes(3);
      });
      await vi.waitFor(() => {
        expect(wait).toHaveBeenCalledTimes(2);
      });
      expect(wait.mock.calls.map((call) => call[0])).toEqual([1000, 4000]);
    });

    it('makes the initial attempt plus three retries before logging failure', async () => {
      const { service, transport, wait, error } = createService();
      transport.send.mockRejectedValue(
        Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }),
      );

      expect(() =>
        service.sendEmailInBackground({ ...baseInput, templateName: 'welcome' }),
      ).not.toThrow();

      await vi.waitFor(() => {
        expect(error).toHaveBeenCalled();
      });
      expect(transport.send).toHaveBeenCalledTimes(4);
      expect(wait.mock.calls.map((call) => call[0])).toEqual([
        1000, 4000, 15000,
      ]);
      expect(error.mock.calls.flat().join(' ')).toContain('outcome=failed');
    });

    it('does not retry non-retryable failures', async () => {
      const { service, transport, wait, error } = createService();
      transport.send.mockRejectedValue(
        Object.assign(new Error('auth'), { code: 'EAUTH', responseCode: 535 }),
      );

      service.sendEmailInBackground(baseInput);

      await vi.waitFor(() => {
        expect(error).toHaveBeenCalled();
      });
      expect(transport.send).toHaveBeenCalledTimes(1);
      expect(wait).not.toHaveBeenCalled();
    });

    it('never throws into the caller when the transport throws synchronously', async () => {
      const { service, transport, wait, error } = createService();
      transport.send.mockImplementation(() => {
        throw new Error('boom');
      });

      expect(() => service.sendEmailInBackground(baseInput)).not.toThrow();

      await vi.waitFor(() => {
        expect(error).toHaveBeenCalled();
      });
      expect(transport.send).toHaveBeenCalledTimes(1);
      expect(wait).not.toHaveBeenCalled();
    });

    it('does not throw or call the transport for an invalid recipient', async () => {
      const { service, transport, error } = createService();

      expect(() =>
        service.sendEmailInBackground({ ...baseInput, to: 'nope' }),
      ).not.toThrow();

      expect(transport.send).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
      const messages = error.mock.calls.flat().join(' ');
      expect(messages).not.toContain('482913');
    });
  });

  describe('lifecycle', () => {
    it('verifies SMTP at startup in production and logs a warning without crashing on failure', async () => {
      const transport = createTransport({
        verify: vi.fn().mockRejectedValue(new Error('provider down')),
      });
      const { service, warn } = createService(transport, {
        nodeEnv: 'production',
        transport: 'smtp',
      });

      await expect(service.onModuleInit()).resolves.toBeUndefined();

      expect(transport.verify).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('SMTP connection verification failed'),
      );
    });

    it('logs success when startup verification succeeds', async () => {
      const transport = createTransport();
      const { service, log } = createService(transport, {
        nodeEnv: 'production',
        transport: 'smtp',
      });

      await service.onModuleInit();

      expect(transport.verify).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith('SMTP connection verified');
    });

    it('does not verify SMTP outside a production SMTP configuration', async () => {
      const transport = createTransport();
      const { service } = createService(transport, {
        nodeEnv: 'development',
        transport: 'console',
      });

      await service.onModuleInit();

      expect(transport.verify).not.toHaveBeenCalled();
    });

    it('closes the transport on module destroy', async () => {
      const transport = createTransport();
      const { service } = createService(transport);

      await service.onModuleDestroy();

      expect(transport.close).toHaveBeenCalledTimes(1);
    });
  });
});
