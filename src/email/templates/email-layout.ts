export const EMAIL_FONT_STACK =
  "Inter, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
export const EMAIL_MONO_STACK =
  "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/** Removes line breaks from values used in a Subject header. */
export function sanitizeHeaderText(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

/** First word of a name, or "there" when no name is available. */
export function getFirstName(name?: string | null): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) {
    return 'there';
  }
  return trimmed.split(/\s+/)[0];
}

/** "December 19, 2026 at 2:05 PM UTC" */
export function formatUtcDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'an unknown time (UTC)';
  }

  const formatted = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);
  return `${formatted} UTC`;
}

export function formatMinutes(value: number): string {
  return `${value} ${value === 1 ? 'minute' : 'minutes'}`;
}

interface EmailLayoutParams {
  appName: string;
  preheader: string;
  contentHtml: string;
}

/**
 * Shared table-based layout with inline styles. It intentionally uses a light
 * color scheme with explicit `bgcolor` attributes so it stays readable in
 * clients that block images or apply dark-mode transformations.
 */
export function renderEmailLayout({
  appName,
  preheader,
  contentHtml,
}: EmailLayoutParams): string {
  const safeAppName = escapeHtml(appName);
  const glyph = escapeHtml(
    appName.trim().charAt(0).toUpperCase() || 'M',
  );

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${safeAppName}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-container { padding: 24px 12px !important; }
      .email-card-padding { padding: 24px !important; }
    }
  </style>
</head>
<body bgcolor="#F8FAFC" style="margin:0;padding:0;background-color:#F8FAFC;color:#475569;font-family:${EMAIL_FONT_STACK};">
  <div style="display:none;font-size:1px;color:#F8FAFC;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F8FAFC" style="width:100%;background-color:#F8FAFC;">
    <tr>
      <td align="center" class="email-container" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:100%;max-width:600px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;">
          <tr>
            <td class="email-card-padding" style="padding:32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px 0;">
                <tr>
                  <td width="32" height="32" align="center" valign="middle" bgcolor="#16A34A" style="width:32px;height:32px;background-color:#16A34A;border-radius:8px;color:#FFFFFF;font-family:${EMAIL_FONT_STACK};font-size:18px;font-weight:700;line-height:32px;text-align:center;">${glyph}</td>
                  <td style="padding-left:10px;font-family:${EMAIL_FONT_STACK};font-size:18px;font-weight:600;line-height:24px;color:#0F172A;">${safeAppName}</td>
                </tr>
              </table>
              ${contentHtml}
              <div style="margin-top:32px;padding-top:20px;border-top:1px solid #E2E8F0;font-family:${EMAIL_FONT_STACK};font-size:12px;line-height:1.6;color:#64748B;">
                You received this email because of activity on your ${safeAppName} account.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface ParagraphOptions {
  color?: string;
  fontWeight?: string | number;
  marginBottom?: number;
}

export function renderParagraph(
  text: string,
  options: ParagraphOptions = {},
): string {
  const {
    color = '#475569',
    fontWeight,
    marginBottom = 16,
  } = options;
  const weight = fontWeight ? `font-weight:${fontWeight};` : '';

  return `<p style="margin:0 0 ${marginBottom}px;font-family:${EMAIL_FONT_STACK};font-size:16px;line-height:1.6;color:${color};${weight}">${escapeHtml(text)}</p>`;
}

export function renderOrderedList(items: ReadonlyArray<string>): string {
  return `<ol style="margin:0 0 16px;padding-left:22px;font-family:${EMAIL_FONT_STACK};font-size:16px;line-height:1.6;color:#475569;">${items
    .map(
      (item) =>
        `<li style="margin:0 0 8px;">${escapeHtml(item)}</li>`,
    )
    .join('')}</ol>`;
}

export function renderCodeBox(code: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
    <tr>
      <td align="center" bgcolor="#F8FAFC" style="padding:18px 16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;font-family:${EMAIL_MONO_STACK};font-size:32px;font-weight:700;line-height:1.2;letter-spacing:6px;color:#0F172A;">${escapeHtml(code)}</td>
    </tr>
  </table>`;
}

export function renderNote(text: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
    <tr>
      <td bgcolor="#F0FDF4" style="padding:14px 16px;background-color:#F0FDF4;border-left:4px solid #16A34A;border-radius:6px;font-family:${EMAIL_FONT_STACK};font-size:14px;line-height:1.6;color:#166534;">${escapeHtml(text)}</td>
    </tr>
  </table>`;
}

export interface ButtonParams {
  href: string;
  label: string;
}

export function renderButton({ href, label }: ButtonParams): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
    <tr>
      <td align="center" bgcolor="#15803D" style="background-color:#15803D;border-radius:10px;">
        <a href="${escapeHtml(href)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 24px;mso-padding-alt:14px 24px;font-family:${EMAIL_FONT_STACK};font-size:16px;font-weight:600;line-height:1.2;color:#FFFFFF;text-decoration:none;border-radius:10px;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;
}
