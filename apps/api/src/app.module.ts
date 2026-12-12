import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { ApplicationCompositionModule } from './application-composition.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseErrorLogFilter } from './database/database-error-log.filter.js';
import { IdentityModule } from './identity/identity.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    IdentityModule,
    ApplicationCompositionModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Database failures are logged without the values a request sent.
    { provide: APP_FILTER, useClass: DatabaseErrorLogFilter },
  ],
})
export class AppModule {}
