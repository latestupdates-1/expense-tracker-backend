import {
  formatMinutes,
  getFirstName,
  renderCodeBox,
  renderEmailLayout,
  renderNote,
  renderParagraph,
  sanitizeHeaderText,
} from './email-layout.js';
import type {
  CodeEmailParams,
  EmailTemplate,
  RenderedEmail,
} from './template.types.js';

export const PASSWORD_RESET_CODE_EMAIL_NAME = 'passwordResetCode';
export const PASSWORD_RESET_CODE_EMAIL_PREHEADER =
  'Use this code to reset your password.';

export const passwordResetCodeEmailTemplate: EmailTemplate<CodeEmailParams> = {
  name: PASSWORD_RESET_CODE_EMAIL_NAME,
  render(params: CodeEmailParams): RenderedEmail {
    const appName = params.appName?.trim() || 'My Finance';
    const safeAppName = sanitizeHeaderText(appName);
    const firstName = getFirstName(params.name);
    const expiry = formatMinutes(params.expiresInMinutes);
    const subject = `Reset your ${safeAppName} password`;

    const contentHtml = [
      renderParagraph(`Hi ${firstName},`),
      renderParagraph(
        'We received a request to reset your password. Enter this code to continue:',
      ),
      renderCodeBox(params.code),
      renderParagraph(
        `This code expires in ${expiry} and can only be used once.`,
      ),
      renderNote(
        'Never share this code with anyone. We will never ask for it.',
      ),
      renderParagraph(
        "If you didn't ask to reset your password, ignore this email. Your password won't change.",
      ),
    ].join('');

    const text = [
      `Hi ${firstName},`,
      '',
      'We received a request to reset your password. Enter this code to continue:',
      '',
      params.code,
      '',
      `This code expires in ${expiry} and can only be used once.`,
      '',
      'Never share this code with anyone. We will never ask for it.',
      '',
      "If you didn't ask to reset your password, ignore this email. Your password won't change.",
    ].join('\n');

    return {
      subject,
      html: renderEmailLayout({
        appName,
        preheader: PASSWORD_RESET_CODE_EMAIL_PREHEADER,
        contentHtml,
      }),
      text,
    };
  },
};
