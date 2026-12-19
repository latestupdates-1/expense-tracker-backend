import {
  getFirstName,
  renderButton,
  renderEmailLayout,
  renderOrderedList,
  renderParagraph,
  sanitizeHeaderText,
} from './email-layout.js';
import type {
  EmailTemplate,
  RenderedEmail,
  WelcomeEmailParams,
} from './template.types.js';

export const WELCOME_EMAIL_NAME = 'welcome';
export const WELCOME_EMAIL_PREHEADER =
  "Your account is ready. Here's how to get started.";

export const welcomeEmailTemplate: EmailTemplate<WelcomeEmailParams> = {
  name: WELCOME_EMAIL_NAME,
  render(params: WelcomeEmailParams): RenderedEmail {
    const appName = params.appName?.trim() || 'My Finance';
    const safeAppName = sanitizeHeaderText(appName);
    const firstName = getFirstName(params.name);
    const subject = `Welcome to ${safeAppName}`;

    const contentHtml = [
      renderParagraph(`Hi ${firstName},`),
      renderParagraph(`Welcome to ${appName}. Your account is ready.`, {
        color: '#0F172A',
        fontWeight: 600,
      }),
      renderParagraph('A quick way to get started:', {
        color: '#0F172A',
        fontWeight: 600,
        marginBottom: 8,
      }),
      renderOrderedList([
        'Sign in to your account.',
        'Record your first income or expense.',
        'Check your dashboard to see your balance and monthly activity.',
      ]),
      renderButton({
        href: params.loginUrl,
        label: `Open ${appName}`,
      }),
    ].join('');

    const text = [
      `Hi ${firstName},`,
      '',
      `Welcome to ${safeAppName}. Your account is ready.`,
      '',
      'A quick way to get started:',
      '1. Sign in to your account.',
      '2. Record your first income or expense.',
      '3. Check your dashboard to see your balance and monthly activity.',
      '',
      `Open ${safeAppName}: ${params.loginUrl}`,
    ].join('\n');

    return {
      subject,
      html: renderEmailLayout({
        appName,
        preheader: WELCOME_EMAIL_PREHEADER,
        contentHtml,
      }),
      text,
    };
  },
};
