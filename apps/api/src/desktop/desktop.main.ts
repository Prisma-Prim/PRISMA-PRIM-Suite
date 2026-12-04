import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureMissionPlanTransport } from '../mission-plan/mission-plan-http.js';
import { DesktopAppModule } from './desktop-app.module.js';
import { DesktopIdentity } from './desktop-identity.js';

function required(name: string) {
  const value = process.env[name];
  if (!value)
    throw new Error('PRISMA desktop launch configuration is incomplete.');
  return value;
}

async function bootstrap() {
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.DEMONSTRATION_MODE !== undefined
  ) {
    throw new Error('PRISMA desktop requires its packaged runtime.');
  }
  const identity = new DesktopIdentity(
    {
      provider: 'desktop',
      subject: required('ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT'),
      displayName: required('PRISMA_DESKTOP_ACCOUNT'),
      email: 'local@prisma.invalid',
    },
    required('PRISMA_DESKTOP_LAUNCH_KEY'),
  );
  delete process.env.PRISMA_DESKTOP_LAUNCH_KEY;
  const staticRoot = resolve(required('PRISMA_DESKTOP_WEB_ROOT'));
  const app = await NestFactory.create<NestExpressApplication>(
    DesktopAppModule.register(identity),
    { logger: false },
  );
  app.use(
    (
      request: {
        headers: { host?: string; origin?: string };
        url?: string;
        method?: string;
        socket: { localPort?: number };
      },
      response: {
        statusCode: number;
        end(): void;
        setHeader(name: string, value: string): void;
      },
      next: () => void,
    ) => {
      const allowedHost = `127.0.0.1:${request.socket.localPort}`;
      const localFileHandoff =
        request.headers.origin === 'null' &&
        request.method === 'POST' &&
        request.url === '/api/desktop-session/open';
      if (
        request.socket.localPort === undefined ||
        request.headers.host !== allowedHost ||
        (request.headers.origin !== undefined &&
          !localFileHandoff &&
          request.headers.origin !== `http://${allowedHost}`)
      ) {
        response.statusCode = 403;
        response.end();
        return;
      }
      response.setHeader('Referrer-Policy', 'no-referrer');
      next();
    },
  );
  app.useStaticAssets(staticRoot);
  configureMissionPlanTransport(app);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  process.send?.({ origin });
  process.on('disconnect', () => {
    void app.close();
  });
}

void bootstrap();
