import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { requireActorContext } from '../access/actor-context.adapter.js';
import {
  AuditAgentActorGuard,
  requireDeclaredLabels,
  type AuditAgentRequest,
} from './audit-agent-identity.js';
import { AuditAgentService } from './audit-agent.service.js';
import { AuditFormDrafts } from './form-drafts.service.js';
import { AuditImprovement } from './improvement.service.js';
import { AuditReadingSteps } from './reading-steps.service.js';

/**
 * The read-and-draft agent channel (PRD §5): no route here writes native
 * data. The one answer it records is a member's own answer to a rule
 * question, given in the agent conversation (PRD §10).
 */
@Controller('audit-agent')
@UseGuards(AuditAgentActorGuard)
export class AuditAgentController {
  constructor(
    private readonly agent: AuditAgentService,
    private readonly readings: AuditReadingSteps,
    private readonly drafts: AuditFormDrafts,
    private readonly improvement: AuditImprovement,
  ) {}

  @Get('dossiers')
  dossiers(@Req() request: AuditAgentRequest, @Query() query: unknown) {
    return this.agent.listDossiers(
      requireActorContext(request),
      requireDeclaredLabels(request),
      query,
    );
  }

  @Post('selections')
  select(
    @Req() request: AuditAgentRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.agent.select(
      requireActorContext(request),
      requireDeclaredLabels(request),
      body,
      key,
    );
  }

  @Get('selections/:selectionId/pieces')
  pieces(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Query() query: unknown,
  ) {
    return this.agent.pieces(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      query,
    );
  }

  @Post('selections/:selectionId/reading-steps')
  @HttpCode(200)
  readingStep(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.readings.step(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      body,
      key,
    );
  }

  @Get('selections/:selectionId/findings')
  findings(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Query() query: unknown,
  ) {
    return this.agent.findings(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      query,
    );
  }

  @Get('selections/:selectionId/passages')
  passage(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Query() query: unknown,
  ) {
    return this.agent.passage(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      query,
    );
  }

  @Get('selections/:selectionId/pieces/:pieceId/passages')
  piecePassages(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Param('pieceId') pieceId: string,
    @Query() query: unknown,
  ) {
    return this.agent.piecePassages(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      pieceId,
      query,
    );
  }

  @Get('selections/:selectionId/search')
  search(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Query() query: unknown,
  ) {
    return this.agent.search(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      query,
    );
  }

  @Get('selections/:selectionId/form-models/:family')
  formModel(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Param('family') family: string,
  ) {
    return this.drafts.formModel(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      family,
    );
  }

  @Post('selections/:selectionId/drafts')
  submitDraft(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.drafts.submit(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
      body,
      key,
    );
  }

  @Get('selections/:selectionId/drafts')
  listDrafts(
    @Req() request: AuditAgentRequest,
    @Param('selectionId') selectionId: string,
  ) {
    return this.drafts.listDrafts(
      requireActorContext(request),
      requireDeclaredLabels(request),
      selectionId,
    );
  }

  @Get('rule-questions')
  ruleQuestions(@Req() request: AuditAgentRequest, @Query() query: unknown) {
    return this.improvement.agentQuestions(
      requireActorContext(request),
      requireDeclaredLabels(request),
      query,
    );
  }

  @Post('rule-questions/answers')
  answerRuleQuestion(
    @Req() request: AuditAgentRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.improvement.answerQuestion(
      requireActorContext(request),
      requireDeclaredLabels(request),
      body,
      key,
    );
  }
}
