import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './app.factory';

// Long-running server entry (local dev, Docker, Render). Vercel uses
// serverless.ts instead.
async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await createApp();

  app.enableShutdownHooks();

  const apiPrefix = process.env.API_PREFIX ?? 'api/v1';
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');

  logger.log(`RecruitFlow API running on http://localhost:${port}/${apiPrefix}`);
  logger.log(`Swagger OpenAPI Documentation available at http://localhost:${port}/api/docs`);
}

bootstrap();
