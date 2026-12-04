import {
  Body,
  Controller,
  Delete,
  type DynamicModule,
  Global,
  Header,
  Headers,
  HttpCode,
  Module,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { EXTERNAL_IDENTITY_VERIFIER } from '../access/external-identity-verifier.js';
import { IDENTITY_SESSION_REVOKER } from '../access/identity-session-revoker.js';
import { AppController } from '../app.controller.js';
import { AppService } from '../app.service.js';
import { ApplicationCompositionModule } from '../application-composition.module.js';
import { PRIVATE_DOCUMENT_SCANNER } from '../documents/document-malware-scanner.js';
import { DesktopDocumentScanner } from './desktop-document-scanner.js';
import { DesktopIdentity } from './desktop-identity.js';

@Controller('desktop-session')
class DesktopSessionController {
  constructor(private readonly identity: DesktopIdentity) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  redeem(
    @Headers('origin') origin: string | undefined,
    @Headers('host') host: string,
    @Body() key: unknown,
  ) {
    this.assertBrowserOrigin(origin, host);
    const provided =
      typeof key === 'object' && key !== null && 'key' in key
        ? key.key
        : undefined;
    return { token: this.identity.redeem(provided) };
  }

  @Delete()
  @HttpCode(204)
  end(
    @Headers('origin') origin: string | undefined,
    @Headers('host') host: string,
    @Headers('authorization') authorization: string | undefined,
  ) {
    this.assertBrowserOrigin(origin, host);
    this.identity.signOut(authorization);
    process.send?.({ event: 'stop' });
  }

  @Post('launcher')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  newHandoff(@Headers('authorization') authorization: string | undefined) {
    const secret = process.env.PRISMA_DESKTOP_CONTROL_KEY;
    if (
      !secret ||
      !authorization ||
      !/^Bearer [a-f0-9]{64}$/.test(authorization) ||
      secret.length !== 64 ||
      !timingSafeEqual(Buffer.from(authorization.slice(7)), Buffer.from(secret))
    ) {
      throw new UnauthorizedException();
    }
    return { key: this.identity.issueHandoff() };
  }

  private assertBrowserOrigin(origin: string | undefined, host: string) {
    if (origin !== `http://${host}`) throw new UnauthorizedException();
  }
}

@Global()
@Module({})
class DesktopIdentityModule {
  static register(identity: DesktopIdentity): DynamicModule {
    return {
      module: DesktopIdentityModule,
      providers: [
        { provide: DesktopIdentity, useValue: identity },
        { provide: EXTERNAL_IDENTITY_VERIFIER, useExisting: DesktopIdentity },
        { provide: IDENTITY_SESSION_REVOKER, useExisting: DesktopIdentity },
        {
          provide: PRIVATE_DOCUMENT_SCANNER,
          useFactory: () => {
            const executable = process.env.PRISMA_DESKTOP_CLAMSCAN;
            const signatures = process.env.PRISMA_DESKTOP_CLAM_SIGNATURES;
            return new DesktopDocumentScanner(
              executable && signatures ? { executable, signatures } : undefined,
            );
          },
        },
      ],
      exports: [
        EXTERNAL_IDENTITY_VERIFIER,
        IDENTITY_SESSION_REVOKER,
        PRIVATE_DOCUMENT_SCANNER,
      ],
      controllers: [DesktopSessionController],
    };
  }
}

@Module({})
export class DesktopAppModule {
  static register(identity: DesktopIdentity): DynamicModule {
    return {
      module: DesktopAppModule,
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DesktopIdentityModule.register(identity),
        ApplicationCompositionModule,
      ],
      controllers: [AppController],
      providers: [AppService],
    };
  }
}
