export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface EmailTemplate<P> {
  readonly name: string;
  render(params: P): RenderedEmail;
}

export interface BaseTemplateParams {
  /** Display name used in the header, footer and copy. */
  appName?: string;
}

export interface WelcomeEmailParams extends BaseTemplateParams {
  name?: string | null;
  loginUrl: string;
}

export interface CodeEmailParams extends BaseTemplateParams {
  name?: string | null;
  code: string;
  expiresInMinutes: number;
}

export interface PasswordChangedEmailParams extends BaseTemplateParams {
  name?: string | null;
  changedAt: Date | string;
  resetUrl: string;
}
