import {
  formatUtcDateTime,
  getFirstName,
  renderButton,
  renderEmailLayout,
  renderParagraph,
  sanitizeHeaderText,
} from './email-layout.js';
import type {
  EmailTemplate,
  PasswordChangedEmailParams,
  RenderedEmail,
} from './template.types.js';

export const PASSWORD_CHANGED_EMAIL_NAME = 'passwordChanged';
export const PASSWORD_CHANGED_EMAIL_PREHEADER =
  "If this wasn't you, reset your password now.";

export const passwordChangedEmailTemplate: EmailTemplate<PasswordChangedEmailParams> =
  {
    name: PASSWORD_CHANGED_EMAIL_NAME,
    render(params: PasswordChangedEmailParams): RenderedEmail {
      const appName = params.appName?.trim() || 'My Finance';
      const safeAppName = sanitizeHeaderText(appName);
      const firstName = getFirstName(params.name);
      const changedAt = formatUtcDateTime(params.changedAt);
      const subject = `Your ${safeAppName} password was changed`;

      const contentHtml = [
        renderParagraph(`Hi ${firstName},`),
        renderParagraph(`Your password was changed on ${changedAt}.`, {
          color: '#0F172A',
          fontWeight: 600,
        }),
        renderParagraph('If you made this change, no action is needed.'),
        renderParagraph("If this wasn't you, reset your password right away."),
        renderButton({
          href: params.resetUrl,
          label: 'Reset password',
        }),
      ].join('');

      const text = [
        `Hi ${firstName},`,
        '',
        `Your password was changed on ${changedAt}.`,
        '',
        'If you made this change, no action is needed.',
        '',
        "If this wasn't you, reset your password right away.",
        '',
        `Reset password: ${params.resetUrl}`,
      ].join('\n');

      return {
        subject,
        html: renderEmailLayout({
          appName,
          preheader: PASSWORD_CHANGED_EMAIL_PREHEADER,
          contentHtml,
        }),
        text,
      };
    },
  };
