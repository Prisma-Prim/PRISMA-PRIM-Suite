import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { CertificationModule } from '../certification/certification.module.js';
import { ClientModule } from '../client/client.module.js';
import { ServerClockModule } from '../clock/server-clock.js';
import { DatabaseModule } from '../database/database.module.js';
import { DocumentFamilyAccess } from '../documents/document-family-access.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { DossierInventoryService } from '../dossier-analysis/inventory.service.js';
import { DossierSourceAccess } from '../dossier-analysis/source-access.js';
import { ProjectModule } from '../project/project.module.js';
import { AuditAgentScope } from './audit-agent-scope.js';
import { AUDIT_ASSISTANCE_WEB_PROVIDERS } from './audit-assistance-web.controller.js';
import { AuditAgentService } from './audit-agent.service.js';
import { AuditDossierPieces } from './dossier-pieces.js';
import { AuditFormDrafts } from './form-drafts.service.js';
import { AuditAgentInteractions } from './interactions.js';
import { AuditNativeRecords } from './native-records.js';
import { READING_RUNTIME, SYSTEM_READING_RUNTIME } from './reading-runtime.js';
import { AuditReadingSteps } from './reading-steps.service.js';
import { AuditRuleSet } from './rule-set.js';

/**
 * Agent audit assistance: the read-and-draft agent channel over a selected
 * Case's dossier. The Dossier Analysis source boundary is provided here
 * rather than re-exported, so that module's public surface stays unchanged.
 * Controllers are registered by the application composition, where the
 * actor guards and their identity providers live.
 */
@Module({
  imports: [
    AccessModule,
    CertificationModule,
    ClientModule,
    DatabaseModule,
    DocumentsModule,
    ProjectModule,
    ServerClockModule,
  ],
  providers: [
    DocumentFamilyAccess,
    DossierSourceAccess,
    DossierInventoryService,
    AuditAgentScope,
    AuditAgentInteractions,
    AuditDossierPieces,
    AuditNativeRecords,
    AuditRuleSet,
    AuditAgentService,
    AuditReadingSteps,
    { provide: READING_RUNTIME, useValue: SYSTEM_READING_RUNTIME },
    AuditFormDrafts,
    ...AUDIT_ASSISTANCE_WEB_PROVIDERS,
  ],
  exports: [
    AuditAgentScope,
    AuditAgentInteractions,
    AuditDossierPieces,
    AuditNativeRecords,
    AuditRuleSet,
    AuditAgentService,
    AuditReadingSteps,
    AuditFormDrafts,
    ...AUDIT_ASSISTANCE_WEB_PROVIDERS,
  ],
})
export class AuditAssistanceModule {}
