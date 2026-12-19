import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  loginCodeEmailTemplate,
  passwordChangedEmailTemplate,
  passwordResetCodeEmailTemplate,
  welcomeEmailTemplate,
} from './templates/index.js';

/**
 * Renders every email template with sample data into `.email-preview/` so the
 * layout can be opened in a browser. It never sends anything and needs no
 * network access.
 */
const OUTPUT_DIR = join(process.cwd(), '.email-preview');
const APP_NAME = 'My Finance';
const APP_URL = 'http://localhost:3001';

const samples = [
  {
    fileName: 'welcome',
    rendered: welcomeEmailTemplate.render({
      appName: APP_NAME,
      name: 'Ngabo Oreste',
      loginUrl: `${APP_URL}/login`,
    }),
  },
  {
    fileName: 'login-code',
    rendered: loginCodeEmailTemplate.render({
      appName: APP_NAME,
      name: 'Ngabo Oreste',
      code: '482913',
      expiresInMinutes: 10,
    }),
  },
  {
    fileName: 'password-reset-code',
    rendered: passwordResetCodeEmailTemplate.render({
      appName: APP_NAME,
      name: 'Ngabo Oreste',
      code: '731204',
      expiresInMinutes: 15,
    }),
  },
  {
    fileName: 'password-changed',
    rendered: passwordChangedEmailTemplate.render({
      appName: APP_NAME,
      name: 'Ngabo Oreste',
      changedAt: new Date('2026-12-19T14:05:00.000Z'),
      resetUrl: `${APP_URL}/forgot-password`,
    }),
  },
];

async function main(): Promise<void> {
  await rm(OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(OUTPUT_DIR, { recursive: true });

  const links: string[] = [];
  for (const sample of samples) {
    await writeFile(
      join(OUTPUT_DIR, `${sample.fileName}.html`),
      sample.rendered.html,
      'utf8',
    );
    await writeFile(
      join(OUTPUT_DIR, `${sample.fileName}.txt`),
      sample.rendered.text,
      'utf8',
    );
    links.push(
      `<li><a href="./${sample.fileName}.html">${sample.fileName}</a> &mdash; ${sample.rendered.subject}</li>`,
    );
    process.stdout.write(
      `Rendered ${sample.fileName}: ${sample.rendered.subject}\n`,
    );
  }

  await writeFile(
    join(OUTPUT_DIR, 'index.html'),
    `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Email previews</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;">
  <h1>Email previews</h1>
  <ul>${links.join('')}</ul>
</body>
</html>`,
    'utf8',
  );

  process.stdout.write(`Preview written to ${OUTPUT_DIR}\n`);
}

await main();
