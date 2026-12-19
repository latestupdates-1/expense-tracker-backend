import {
  formatUtcDateTime,
  getFirstName,
  sanitizeHeaderText,
} from './email-layout.js';
import {
  loginCodeEmailTemplate,
  passwordChangedEmailTemplate,
  passwordResetCodeEmailTemplate,
  welcomeEmailTemplate,
} from './index.js';

describe('email templates', () => {
  const appName = 'My Finance';
  const baseUrl = 'https://app.example.com';

  describe('shared layout', () => {
    it('renders the branded, image-free table layout with light color scheme', () => {
      const { html } = welcomeEmailTemplate.render({
        appName,
        name: 'Ngabo Oreste',
        loginUrl: `${baseUrl}/login`,
      });

      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('<meta name="color-scheme" content="light">');
      expect(html).toContain('max-width:600px');
      expect(html).toContain('bgcolor="#F8FAFC"');
      expect(html).toContain('background-color:#F8FAFC');
      expect(html).toContain('border:1px solid #E2E8F0');
      expect(html).toContain('border-radius:12px');
      expect(html).toContain('padding:32px');
      expect(html).toContain('padding: 24px !important');
      expect(html).toContain('bgcolor="#16A34A"');
      expect(html).toContain(
        'You received this email because of activity on your My Finance account.',
      );
      expect(html).toContain('Inter, -apple-system, Segoe UI, Roboto');
      expect(html.toLowerCase()).not.toContain('<img');
      expect(html.toLowerCase()).not.toContain('unsubscribe');
      expect(html.toLowerCase()).not.toContain('tracking');
    });

    it('escapes HTML in dynamic values and query-string URLs', () => {
      const rendered = loginCodeEmailTemplate.render({
        appName,
        name: '<script>alert(1)</script>',
        code: '<b>"123"&</b>',
        expiresInMinutes: 10,
      });

      expect(rendered.html).not.toContain('<script>');
      expect(rendered.html).toContain(
        '&lt;script&gt;alert(1)&lt;/script&gt;',
      );
      expect(rendered.html).toContain(
        '&lt;b&gt;&quot;123&quot;&amp;&lt;/b&gt;',
      );

      const welcome = welcomeEmailTemplate.render({
        appName,
        name: '"><img src=x>',
        loginUrl: `${baseUrl}/login?next="><script>`,
      });
      expect(welcome.html).not.toContain('<img');
      expect(welcome.html).not.toContain('<script>');
      expect(welcome.html).toContain('&quot;&gt;&lt;img');
      expect(welcome.html).toContain('&quot;&gt;&lt;script&gt;');
    });

    it('escapes app name in the layout and body', () => {
      const { html } = welcomeEmailTemplate.render({
        appName: '<b>Evil & Co</b>',
        name: 'Ada',
        loginUrl: `${baseUrl}/login`,
      });

      expect(html).not.toContain('<b>Evil');
      expect(html).toContain('&lt;b&gt;Evil &amp; Co&lt;/b&gt;');
    });
  });

  describe('welcome', () => {
    it('renders subject, preheader, HTML and plain text with the expected copy', () => {
      const rendered = welcomeEmailTemplate.render({
        appName,
        name: 'Ngabo Oreste',
        loginUrl: `${baseUrl}/login`,
      });

      expect(rendered.subject).toBe('Welcome to My Finance');
      expect(rendered.html).toContain(
        'Your account is ready. Here&#39;s how to get started.',
      );
      expect(rendered.html).toContain('Hi Ngabo,');
      expect(rendered.html).toContain(
        'Welcome to My Finance. Your account is ready.',
      );
      expect(rendered.html).toContain('A quick way to get started:');
      expect(rendered.html).toContain('Sign in to your account.');
      expect(rendered.html).toContain(
        'Record your first income or expense.',
      );
      expect(rendered.html).toContain(
        'Check your dashboard to see your balance and monthly activity.',
      );
      expect(rendered.html).toContain('href="https://app.example.com/login"');
      expect(rendered.html).toContain('Open My Finance');

      expect(rendered.text).toContain('Hi Ngabo,');
      expect(rendered.text).toContain(
        'Welcome to My Finance. Your account is ready.',
      );
      expect(rendered.text).toContain('1. Sign in to your account.');
      expect(rendered.text).toContain(
        '2. Record your first income or expense.',
      );
      expect(rendered.text).toContain(
        '3. Check your dashboard to see your balance and monthly activity.',
      );
      expect(rendered.text).toContain(
        'Open My Finance: https://app.example.com/login',
      );
    });

    it('falls back to "Hi there," when no name is available', () => {
      const rendered = welcomeEmailTemplate.render({
        appName,
        name: '   ',
        loginUrl: `${baseUrl}/login`,
      });

      expect(rendered.html).toContain('Hi there,');
      expect(rendered.text).toContain('Hi there,');
    });
  });

  describe('loginCode', () => {
    it('includes the code and expiry in both bodies but never in the subject', () => {
      const rendered = loginCodeEmailTemplate.render({
        appName,
        name: 'Ada Lovelace',
        code: '482913',
        expiresInMinutes: 10,
      });

      expect(rendered.subject).toBe('Your My Finance sign-in code');
      expect(rendered.subject).not.toContain('482913');
      expect(rendered.html).toContain(
        'Use this code to finish signing in.',
      );
      expect(rendered.html).toContain('Hi Ada, use this code to finish signing in:');
      expect(rendered.html).toContain('482913');
      expect(rendered.html).toContain(
        'This code expires in 10 minutes and can only be used once.',
      );
      expect(rendered.html).toContain(
        'Never share this code with anyone. We will never ask for it.',
      );
      expect(rendered.html).toContain(
        "If you didn&#39;t try to sign in, you can ignore this email. Consider changing your password if you keep receiving these.",
      );

      expect(rendered.text).toContain('Hi Ada, use this code to finish signing in:');
      expect(rendered.text.split('\n')).toContain('482913');
      expect(rendered.text).toContain(
        'This code expires in 10 minutes and can only be used once.',
      );
      expect(rendered.text).toContain(
        'Never share this code with anyone. We will never ask for it.',
      );
    });

    it('uses a singular minute label for a one-minute expiry', () => {
      const rendered = loginCodeEmailTemplate.render({
        appName,
        name: 'Ada',
        code: '111111',
        expiresInMinutes: 1,
      });

      expect(rendered.html).toContain('expires in 1 minute and');
      expect(rendered.text).toContain('expires in 1 minute and');
    });
  });

  describe('passwordResetCode', () => {
    it('includes the code and expiry in both bodies but never in the subject', () => {
      const rendered = passwordResetCodeEmailTemplate.render({
        appName,
        name: 'Ada Lovelace',
        code: '731204',
        expiresInMinutes: 15,
      });

      expect(rendered.subject).toBe('Reset your My Finance password');
      expect(rendered.subject).not.toContain('731204');
      expect(rendered.html).toContain(
        'Use this code to reset your password.',
      );
      expect(rendered.html).toContain('Hi Ada,');
      expect(rendered.html).toContain(
        'We received a request to reset your password. Enter this code to continue:',
      );
      expect(rendered.html).toContain('731204');
      expect(rendered.html).toContain(
        'This code expires in 15 minutes and can only be used once.',
      );
      expect(rendered.html).toContain(
        'Never share this code with anyone. We will never ask for it.',
      );
      expect(rendered.html).toContain(
        "If you didn&#39;t ask to reset your password, ignore this email. Your password won&#39;t change.",
      );

      expect(rendered.text).toContain('Hi Ada,');
      expect(rendered.text).toContain(
        'We received a request to reset your password. Enter this code to continue:',
      );
      expect(rendered.text.split('\n')).toContain('731204');
      expect(rendered.text).toContain(
        'This code expires in 15 minutes and can only be used once.',
      );
      expect(rendered.text).toContain(
        "If you didn't ask to reset your password, ignore this email. Your password won't change.",
      );
    });
  });

  describe('passwordChanged', () => {
    it('shows the change time in UTC with a UTC label in both bodies', () => {
      const rendered = passwordChangedEmailTemplate.render({
        appName,
        name: 'Ada Lovelace',
        changedAt: new Date('2026-12-19T14:05:00.000Z'),
        resetUrl: `${baseUrl}/forgot-password`,
      });

      expect(rendered.subject).toBe('Your My Finance password was changed');
      expect(rendered.html).toContain(
        'If this wasn&#39;t you, reset your password now.',
      );
      expect(rendered.html).toContain('Hi Ada,');
      expect(rendered.html).toContain(
        'Your password was changed on December 19, 2026 at 2:05 PM UTC.',
      );
      expect(rendered.html).toContain(
        'If you made this change, no action is needed.',
      );
      expect(rendered.html).toContain(
        "If this wasn&#39;t you, reset your password right away.",
      );
      expect(rendered.html).toContain(
        'href="https://app.example.com/forgot-password"',
      );
      expect(rendered.html).toContain('Reset password');

      expect(rendered.text).toContain('Hi Ada,');
      expect(rendered.text).toContain(
        'Your password was changed on December 19, 2026 at 2:05 PM UTC.',
      );
      expect(rendered.text).toContain(
        'Reset password: https://app.example.com/forgot-password',
      );
    });
  });

  describe('header safety', () => {
    it.each([
      ['welcome', welcomeEmailTemplate, { loginUrl: `${baseUrl}/login` }],
      [
        'loginCode',
        loginCodeEmailTemplate,
        { code: '123456', expiresInMinutes: 10 },
      ],
      [
        'passwordResetCode',
        passwordResetCodeEmailTemplate,
        { code: '123456', expiresInMinutes: 10 },
      ],
      [
        'passwordChanged',
        passwordChangedEmailTemplate,
        {
          changedAt: new Date('2026-12-19T14:05:00.000Z'),
          resetUrl: `${baseUrl}/forgot-password`,
        },
      ],
    ])(
      '%s strips CR/LF and NUL from the subject when the app name is malicious',
      (_name, template, params) => {
        const rendered = template.render({
          ...(params as object),
          appName: 'My Finance\r\nBcc: attacker@example.com\0',
          name: 'Ada\r\nReply-To: attacker@example.com',
        } as never);

        expect(rendered.subject).not.toMatch(/[\r\n\0]/);
        expect(rendered.subject.split(/\r|\n/)).toHaveLength(1);
        expect(rendered.subject).toContain('My Finance');
      },
    );
  });

  describe('helpers', () => {
    it('extracts the first name safely', () => {
      expect(getFirstName('  Ngabo Oreste  ')).toBe('Ngabo');
      expect(getFirstName('')).toBe('there');
      expect(getFirstName(null)).toBe('there');
    });

    it('sanitizes header text', () => {
      expect(sanitizeHeaderText('a\r\nb\0c')).toBe('a b c');
    });

    it('formats UTC dates with an explicit UTC label', () => {
      expect(formatUtcDateTime('2026-12-19T14:05:00.000Z')).toBe(
        'December 19, 2026 at 2:05 PM UTC',
      );
      expect(formatUtcDateTime('not-a-date')).toBe('an unknown time (UTC)');
    });
  });
});
