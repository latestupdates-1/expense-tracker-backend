import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolveEmailConfig } from './email.config.js';
import { EMAIL_CONFIG, EMAIL_TRANSPORT } from './email.constants.js';
import { EmailService } from './email.service.js';
import type { EmailConfig, EmailTransport } from './email.types.js';
import { createEmailTransport } from './transports/create-email-transport.js';

@Module({
  providers: [
    {
      provide: EMAIL_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService): EmailConfig =>
        resolveEmailConfig(configService),
    },
    {
      provide: EMAIL_TRANSPORT,
      inject: [EMAIL_CONFIG],
      useFactory: (config: EmailConfig): EmailTransport =>
        createEmailTransport(config),
    },
    EmailService,
  ],
  exports: [EmailService],
})
export class EmailModule {}
