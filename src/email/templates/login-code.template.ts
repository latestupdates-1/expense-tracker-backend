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

export const LOGIN_CODE_EMAIL_NAME = 'loginCode';
export const LOGIN_CODE_EMAIL_PREHEADER =
  'Use this code to finish signing in.';

export const loginCodeEmailTemplate: EmailTemplate<CodeEmailParams> = {
  name: LOGIN_CODE_EMAIL_NAME,
  render(params: CodeEmailParams): RenderedEmail {
    const appName = params.appName?.trim() || 'My Finance';
    const safeAppName = sanitizeHeaderText(appName);
    const firstName = getFirstName(params.name);
    const expiry = formatMinutes(params.expiresInMinutes);
    const subject = `Your ${safeAppName} sign-in code`;

    const contentHtml = [
      renderParagraph(
        `Hi ${firstName}, use this code to finish signing in:`,
      ),
      renderCodeBox(params.code),
      renderParagraph(
        `This code expires in ${expiry} and can only be used once.`,
      ),
      renderNote(
        'Never share this code with anyone. We will never ask for it.',
      ),
      renderParagraph(
        "If you didn't try to sign in, you can ignore this email. Consider changing your password if you keep receiving these.",
      ),
    ].join('');

    const text = [
      `Hi ${firstName}, use this code to finish signing in:`,
      '',
      params.code,
      '',
      `This code expires in ${expiry} and can only be used once.`,
      '',
      'Never share this code with anyone. We will never ask for it.',
      '',
      "If you didn't try to sign in, you can ignore this email. Consider changing your password if you keep receiving these.",
    ].join('\n');

    return {
      subject,
      html: renderEmailLayout({
        appName,
        preheader: LOGIN_CODE_EMAIL_PREHEADER,
        contentHtml,
      }),
      text,
    };
  },
};
