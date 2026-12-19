import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './config/app.config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app, app.get(ConfigService));
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
