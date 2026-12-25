import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { loadEnv } from './env';

loadEnv();

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance() as {
    set?: (key: string, value: unknown) => void;
  };
  instance.set?.('trust proxy', 1);

  app.use(cookieParser());

  // In production, apps/web proxies /api to the API via rewrites so no CORS is needed.
  if (process.env.NODE_ENV !== 'production') {
    app.enableCors({
      origin: process.env.WEB_URL ?? 'http://localhost:3000',
      credentials: true,
    });
  }

  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
  console.log(`API listening on http://localhost:${port}`);
}

void bootstrap();
