export type {
  BaseTemplateParams,
  CodeEmailParams,
  EmailTemplate,
  PasswordChangedEmailParams,
  RenderedEmail,
  WelcomeEmailParams,
} from './template.types.js';

export {
  LOGIN_CODE_EMAIL_NAME,
  LOGIN_CODE_EMAIL_PREHEADER,
  loginCodeEmailTemplate,
} from './login-code.template.js';
export {
  PASSWORD_CHANGED_EMAIL_NAME,
  PASSWORD_CHANGED_EMAIL_PREHEADER,
  passwordChangedEmailTemplate,
} from './password-changed.template.js';
export {
  PASSWORD_RESET_CODE_EMAIL_NAME,
  PASSWORD_RESET_CODE_EMAIL_PREHEADER,
  passwordResetCodeEmailTemplate,
} from './password-reset-code.template.js';
export {
  WELCOME_EMAIL_NAME,
  WELCOME_EMAIL_PREHEADER,
  welcomeEmailTemplate,
} from './welcome.template.js';
