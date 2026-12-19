/** DI token for the resolved email configuration. */
export const EMAIL_CONFIG = Symbol('EMAIL_CONFIG');

/** DI token for the selected email transport implementation. */
export const EMAIL_TRANSPORT = Symbol('EMAIL_TRANSPORT');

export const EMAIL_DEFAULT_APP_NAME = 'My Finance';
export const EMAIL_DEFAULT_SEND_TIMEOUT_MS = 10_000;

/**
 * In-process retry schedule for background emails: initial attempt plus three
 * retries. Pending background work is intentionally not persisted; if the
 * process restarts before delivery, that email is lost.
 */
export const EMAIL_BACKGROUND_RETRY_DELAYS_MS = [1_000, 4_000, 15_000] as const;
