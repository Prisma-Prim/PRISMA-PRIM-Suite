CREATE TABLE "audit_agent_interactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"capability_version" text NOT NULL,
	"case_id" uuid,
	"declared_client" text,
	"declared_model" text,
	"outcome" text NOT NULL,
	"target_ids" jsonb NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_agent_interactions_shape_check" CHECK ("audit_agent_interactions"."capability_version" = 'audit-agent/v1' AND "audit_agent_interactions"."outcome" ~ '^[a-z_]{1,40}$' AND ("audit_agent_interactions"."declared_client" IS NULL OR "audit_agent_interactions"."declared_client" ~ '^[A-Za-z0-9._:/-]{1,64}$') AND ("audit_agent_interactions"."declared_model" IS NULL OR "audit_agent_interactions"."declared_model" ~ '^[A-Za-z0-9._:/-]{1,64}$') AND jsonb_typeof("audit_agent_interactions"."target_ids") = 'object' AND octet_length("audit_agent_interactions"."target_ids"::text) <= 1024)
);
--> statement-breakpoint
CREATE TABLE "audit_agent_selections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"declared_client" text,
	"declared_model" text,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_agent_selections_shape_check" CHECK ("audit_agent_selections"."fingerprint" ~ '^[a-f0-9]{64}$' AND length("audit_agent_selections"."idempotency_key") BETWEEN 1 AND 200 AND ("audit_agent_selections"."declared_client" IS NULL OR "audit_agent_selections"."declared_client" ~ '^[A-Za-z0-9._:/-]{1,64}$') AND ("audit_agent_selections"."declared_model" IS NULL OR "audit_agent_selections"."declared_model" ~ '^[A-Za-z0-9._:/-]{1,64}$') AND "audit_agent_selections"."expires_at" = "audit_agent_selections"."created_at" + interval '24 hours')
);
--> statement-breakpoint
CREATE TABLE "audit_assistance_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"action" text NOT NULL,
	"target_id" uuid NOT NULL,
	"receipt" jsonb NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_assistance_events_shape_check" CHECK ("audit_assistance_events"."fingerprint" ~ '^[a-f0-9]{64}$' AND length("audit_assistance_events"."idempotency_key") BETWEEN 1 AND 200 AND jsonb_typeof("audit_assistance_events"."receipt") = 'object')
);
--> statement-breakpoint
CREATE TABLE "audit_draft_field_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"field_key" text NOT NULL,
	"draft_revision" integer NOT NULL,
	"decision" text NOT NULL,
	"replacement_value" text,
	"reason_code" text,
	"scope" text NOT NULL,
	"note" text,
	"actor_membership_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_draft_field_reviews_shape_check" CHECK ("audit_draft_field_reviews"."draft_revision" >= 1 AND (("audit_draft_field_reviews"."decision" = 'accept' AND "audit_draft_field_reviews"."replacement_value" IS NULL) OR ("audit_draft_field_reviews"."decision" = 'reject' AND "audit_draft_field_reviews"."replacement_value" IS NULL AND "audit_draft_field_reviews"."reason_code" IS NOT NULL) OR ("audit_draft_field_reviews"."decision" = 'correct' AND "audit_draft_field_reviews"."replacement_value" IS NOT NULL AND length(btrim("audit_draft_field_reviews"."replacement_value")) BETWEEN 1 AND 4000 AND "audit_draft_field_reviews"."reason_code" IS NOT NULL)) AND ("audit_draft_field_reviews"."note" IS NULL OR length("audit_draft_field_reviews"."note") BETWEEN 1 AND 2000))
);
--> statement-breakpoint
CREATE TABLE "audit_form_draft_fields" (
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"field_key" text NOT NULL,
	"status" text NOT NULL,
	"value" text,
	"citations" jsonb NOT NULL,
	"rationale" text,
	"outcome" text NOT NULL,
	"codes" text[] NOT NULL,
	CONSTRAINT "audit_form_draft_fields_pk" PRIMARY KEY("draft_id","field_key"),
	CONSTRAINT "audit_form_draft_fields_shape_check" CHECK ("audit_form_draft_fields"."field_key" ~ '^[a-zA-Z][a-zA-Z0-9]{0,63}$' AND (("audit_form_draft_fields"."status" = 'proposed' AND "audit_form_draft_fields"."value" IS NOT NULL AND length("audit_form_draft_fields"."value") BETWEEN 1 AND 4000) OR ("audit_form_draft_fields"."status" = 'to_complete' AND "audit_form_draft_fields"."value" IS NULL)) AND jsonb_typeof("audit_form_draft_fields"."citations") = 'array' AND jsonb_array_length("audit_form_draft_fields"."citations") <= 10 AND ("audit_form_draft_fields"."rationale" IS NULL OR length("audit_form_draft_fields"."rationale") BETWEEN 1 AND 2000) AND cardinality("audit_form_draft_fields"."codes") <= 40 AND (("audit_form_draft_fields"."outcome" = 'accepted') = (cardinality("audit_form_draft_fields"."codes") = 0)))
);
--> statement-breakpoint
CREATE TABLE "audit_form_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"selection_id" uuid NOT NULL,
	"family" text NOT NULL,
	"model_version" text NOT NULL,
	"case_revision" integer NOT NULL,
	"reading_snapshot_hash" text NOT NULL,
	"rule_set_fingerprint" text NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"declared_client" text,
	"declared_model" text,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"status" text NOT NULL,
	"applied_case_revision" integer,
	"applied_at" timestamp with time zone,
	"applied_by" uuid,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_form_drafts_shape_check" CHECK ("audit_form_drafts"."family" IN ('certification-application','stage-1-plan','stage-2-plan','stage-1-report','stage-2-report','certificate-data','certification-agreement') AND length("audit_form_drafts"."model_version") BETWEEN 1 AND 100 AND "audit_form_drafts"."case_revision" >= 1 AND "audit_form_drafts"."reading_snapshot_hash" ~ '^[a-f0-9]{64}$' AND "audit_form_drafts"."rule_set_fingerprint" ~ '^[a-f0-9]{64}$' AND "audit_form_drafts"."fingerprint" ~ '^[a-f0-9]{64}$' AND length("audit_form_drafts"."idempotency_key") BETWEEN 1 AND 200 AND "audit_form_drafts"."revision" >= 1 AND ("audit_form_drafts"."declared_client" IS NULL OR "audit_form_drafts"."declared_client" ~ '^[A-Za-z0-9._:/-]{1,64}$') AND ("audit_form_drafts"."declared_model" IS NULL OR "audit_form_drafts"."declared_model" ~ '^[A-Za-z0-9._:/-]{1,64}$') AND (("audit_form_drafts"."status" = 'applied') = ("audit_form_drafts"."applied_case_revision" IS NOT NULL AND "audit_form_drafts"."applied_at" IS NOT NULL AND "audit_form_drafts"."applied_by" IS NOT NULL)) AND (("audit_form_drafts"."status" = 'applied') OR ("audit_form_drafts"."applied_case_revision" IS NULL AND "audit_form_drafts"."applied_at" IS NULL AND "audit_form_drafts"."applied_by" IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "audit_improvement_rule_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sequence" integer GENERATED ALWAYS AS IDENTITY (sequence name "audit_improvement_rule_decisions_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"channel" text NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"replaced_by_rule_id" uuid,
	CONSTRAINT "audit_improvement_rule_decisions_shape_check" CHECK ("audit_improvement_rule_decisions"."channel" IN ('human_channel', 'agent_elicited', 'agent_relayed') AND ("audit_improvement_rule_decisions"."replaced_by_rule_id" IS NULL OR ("audit_improvement_rule_decisions"."decision" IN ('disable', 'dismiss') AND "audit_improvement_rule_decisions"."replaced_by_rule_id" <> "audit_improvement_rule_decisions"."rule_id")))
);
--> statement-breakpoint
CREATE TABLE "audit_improvement_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"lineage_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"family" text NOT NULL,
	"field_key" text NOT NULL,
	"parameters" jsonb NOT NULL,
	"instruction" text,
	"instruction_origin" text,
	"severity" text,
	"status" text NOT NULL,
	"source_review_ids" uuid[] NOT NULL,
	"proposed_by" uuid NOT NULL,
	"proposed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_improvement_rules_shape_check" CHECK ("audit_improvement_rules"."version" >= 1 AND "audit_improvement_rules"."field_key" ~ '^[a-zA-Z][a-zA-Z0-9]{0,63}$' AND jsonb_typeof("audit_improvement_rules"."parameters") = 'object' AND octet_length("audit_improvement_rules"."parameters"::text) <= 8192 AND ("audit_improvement_rules"."instruction" IS NULL OR ("audit_improvement_rules"."instruction" = btrim("audit_improvement_rules"."instruction") AND length("audit_improvement_rules"."instruction") BETWEEN 1 AND 600)) AND (("audit_improvement_rules"."instruction" IS NULL) = ("audit_improvement_rules"."instruction_origin" IS NULL)) AND ("audit_improvement_rules"."instruction_origin" IS NULL OR "audit_improvement_rules"."instruction_origin" IN ('generated', 'member')) AND (("audit_improvement_rules"."kind" = 'automatic_check') = ("audit_improvement_rules"."severity" IS NOT NULL)) AND ("audit_improvement_rules"."kind" = 'agent_guidance' OR "audit_improvement_rules"."instruction" IS NULL) AND cardinality("audit_improvement_rules"."source_review_ids") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "audit_piece_provenance_declarations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sequence" integer GENERATED ALWAYS AS IDENTITY (sequence name "audit_piece_provenance_declarations_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"representation_id" uuid,
	"docx_source_id" uuid,
	"sha256" text NOT NULL,
	"kind" text NOT NULL,
	"original_sha256" text,
	"note" text,
	"actor_membership_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_piece_provenance_declarations_shape_check" CHECK (("audit_piece_provenance_declarations"."representation_id" IS NULL) <> ("audit_piece_provenance_declarations"."docx_source_id" IS NULL) AND "audit_piece_provenance_declarations"."sha256" ~ '^[a-f0-9]{64}$' AND "audit_piece_provenance_declarations"."kind" IN ('declared_original', 'declared_technical_copy', 'declared_generated') AND ("audit_piece_provenance_declarations"."original_sha256" IS NULL OR ("audit_piece_provenance_declarations"."kind" = 'declared_technical_copy' AND "audit_piece_provenance_declarations"."original_sha256" ~ '^[a-f0-9]{64}$')) AND ("audit_piece_provenance_declarations"."note" IS NULL OR length("audit_piece_provenance_declarations"."note") BETWEEN 1 AND 500) AND length("audit_piece_provenance_declarations"."idempotency_key") BETWEEN 1 AND 200 AND "audit_piece_provenance_declarations"."fingerprint" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "audit_piece_readings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"representation_id" uuid,
	"docx_source_id" uuid,
	"sha256" text NOT NULL,
	"parser_version" text NOT NULL,
	"state" text NOT NULL,
	"units_total" integer NOT NULL,
	"units_readable" integer NOT NULL,
	"issues" jsonb NOT NULL,
	"passages" jsonb NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "audit_piece_readings_shape_check" CHECK (("audit_piece_readings"."representation_id" IS NULL) <> ("audit_piece_readings"."docx_source_id" IS NULL) AND "audit_piece_readings"."sha256" ~ '^[a-f0-9]{64}$' AND length("audit_piece_readings"."parser_version") BETWEEN 1 AND 100 AND "audit_piece_readings"."units_total" >= 0 AND "audit_piece_readings"."units_readable" BETWEEN 0 AND "audit_piece_readings"."units_total" AND jsonb_typeof("audit_piece_readings"."issues") = 'array' AND jsonb_typeof("audit_piece_readings"."passages") = 'array' AND octet_length("audit_piece_readings"."passages"::text) <= 3145728),
	CONSTRAINT "audit_piece_readings_attempts_check" CHECK ("audit_piece_readings"."attempts" BETWEEN 1 AND 2)
);
--> statement-breakpoint
CREATE TABLE "audit_reading_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"lease_id" uuid,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_reading_jobs_lease_check" CHECK ("audit_reading_jobs"."revision" >= 0 AND ("audit_reading_jobs"."lease_id" IS NULL) = ("audit_reading_jobs"."lease_expires_at" IS NULL) AND "audit_reading_jobs"."updated_at" >= "audit_reading_jobs"."created_at")
);
--> statement-breakpoint
CREATE TABLE "audit_reading_step_receipts" (
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"receipt" jsonb NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_reading_step_receipts_pk" PRIMARY KEY("job_id","actor_membership_id","idempotency_key"),
	CONSTRAINT "audit_reading_step_receipts_shape_check" CHECK ("audit_reading_step_receipts"."fingerprint" ~ '^[a-f0-9]{64}$' AND length("audit_reading_step_receipts"."idempotency_key") BETWEEN 1 AND 200 AND jsonb_typeof("audit_reading_step_receipts"."receipt") = 'object' AND octet_length("audit_reading_step_receipts"."receipt"::text) <= 65536)
);
--> statement-breakpoint
CREATE INDEX "audit_agent_interactions_actor_idx" ON "audit_agent_interactions" USING btree ("workspace_id","company_id","actor_membership_id","recorded_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_agent_selections_actor_key_unique" ON "audit_agent_selections" USING btree ("workspace_id","actor_membership_id","idempotency_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_agent_selections_scope_unique" ON "audit_agent_selections" USING btree ("workspace_id","company_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_assistance_events_command_unique" ON "audit_assistance_events" USING btree ("workspace_id","actor_membership_id","idempotency_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_draft_field_reviews_revision_unique" ON "audit_draft_field_reviews" USING btree ("draft_id","draft_revision");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_form_draft_fields_scope_unique" ON "audit_form_draft_fields" USING btree ("workspace_id","company_id","draft_id","field_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_form_drafts_actor_key_unique" ON "audit_form_drafts" USING btree ("workspace_id","actor_membership_id","idempotency_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_form_drafts_scope_unique" ON "audit_form_drafts" USING btree ("workspace_id","company_id","id");
--> statement-breakpoint
CREATE INDEX "audit_form_drafts_case_idx" ON "audit_form_drafts" USING btree ("workspace_id","company_id","case_id","created_at");
--> statement-breakpoint
CREATE INDEX "audit_improvement_rule_decisions_rule_idx" ON "audit_improvement_rule_decisions" USING btree ("workspace_id","company_id","rule_id","sequence");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_improvement_rules_lineage_version_unique" ON "audit_improvement_rules" USING btree ("lineage_id","version");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_improvement_rules_scope_unique" ON "audit_improvement_rules" USING btree ("workspace_id","company_id","id");
--> statement-breakpoint
CREATE INDEX "audit_improvement_rules_family_idx" ON "audit_improvement_rules" USING btree ("workspace_id","company_id","family","status");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_piece_provenance_declarations_actor_key_unique" ON "audit_piece_provenance_declarations" USING btree ("workspace_id","actor_membership_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "audit_piece_provenance_declarations_case_idx" ON "audit_piece_provenance_declarations" USING btree ("company_id","case_id","sequence");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_piece_readings_identity_unique" ON "audit_piece_readings" USING btree ("company_id","project_id","version_id",coalesce("representation_id", '00000000-0000-0000-0000-000000000000'::uuid),coalesce("docx_source_id", '00000000-0000-0000-0000-000000000000'::uuid),"sha256","parser_version");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_reading_jobs_case_unique" ON "audit_reading_jobs" USING btree ("company_id","case_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "audit_reading_jobs_scope_unique" ON "audit_reading_jobs" USING btree ("workspace_id","company_id","id");
--> statement-breakpoint
ALTER TABLE "audit_agent_interactions" ADD CONSTRAINT "audit_agent_interactions_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_agent_interactions" ADD CONSTRAINT "audit_agent_interactions_case_fk" FOREIGN KEY ("workspace_id","company_id","case_id") REFERENCES "public"."certification_cases"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_agent_interactions" ADD CONSTRAINT "audit_agent_interactions_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_agent_selections" ADD CONSTRAINT "audit_agent_selections_case_fk" FOREIGN KEY ("workspace_id","company_id","case_id") REFERENCES "public"."certification_cases"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_agent_selections" ADD CONSTRAINT "audit_agent_selections_project_fk" FOREIGN KEY ("workspace_id","company_id","project_id") REFERENCES "public"."projects"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_agent_selections" ADD CONSTRAINT "audit_agent_selections_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_assistance_events" ADD CONSTRAINT "audit_assistance_events_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_assistance_events" ADD CONSTRAINT "audit_assistance_events_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_draft_field_reviews" ADD CONSTRAINT "audit_draft_field_reviews_field_fk" FOREIGN KEY ("workspace_id","company_id","draft_id","field_key") REFERENCES "public"."audit_form_draft_fields"("workspace_id","company_id","draft_id","field_key") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_draft_field_reviews" ADD CONSTRAINT "audit_draft_field_reviews_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_form_draft_fields" ADD CONSTRAINT "audit_form_draft_fields_draft_fk" FOREIGN KEY ("workspace_id","company_id","draft_id") REFERENCES "public"."audit_form_drafts"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_form_drafts" ADD CONSTRAINT "audit_form_drafts_case_fk" FOREIGN KEY ("workspace_id","company_id","case_id") REFERENCES "public"."certification_cases"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_form_drafts" ADD CONSTRAINT "audit_form_drafts_project_fk" FOREIGN KEY ("workspace_id","company_id","project_id") REFERENCES "public"."projects"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_form_drafts" ADD CONSTRAINT "audit_form_drafts_selection_fk" FOREIGN KEY ("workspace_id","company_id","selection_id") REFERENCES "public"."audit_agent_selections"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_form_drafts" ADD CONSTRAINT "audit_form_drafts_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_form_drafts" ADD CONSTRAINT "audit_form_drafts_applied_by_fk" FOREIGN KEY ("workspace_id","applied_by") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_improvement_rule_decisions" ADD CONSTRAINT "audit_improvement_rule_decisions_rule_fk" FOREIGN KEY ("workspace_id","company_id","rule_id") REFERENCES "public"."audit_improvement_rules"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_improvement_rule_decisions" ADD CONSTRAINT "audit_improvement_rule_decisions_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_improvement_rule_decisions" ADD CONSTRAINT "audit_improvement_rule_decisions_replaced_by_fk" FOREIGN KEY ("workspace_id","company_id","replaced_by_rule_id") REFERENCES "public"."audit_improvement_rules"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_improvement_rules" ADD CONSTRAINT "audit_improvement_rules_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_improvement_rules" ADD CONSTRAINT "audit_improvement_rules_proposer_fk" FOREIGN KEY ("workspace_id","proposed_by") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_provenance_declarations" ADD CONSTRAINT "audit_piece_provenance_declarations_case_fk" FOREIGN KEY ("workspace_id","company_id","case_id") REFERENCES "public"."certification_cases"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_provenance_declarations" ADD CONSTRAINT "audit_piece_provenance_declarations_project_fk" FOREIGN KEY ("workspace_id","company_id","project_id") REFERENCES "public"."projects"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_provenance_declarations" ADD CONSTRAINT "audit_piece_provenance_declarations_version_fk" FOREIGN KEY ("workspace_id","company_id","document_id","version_id") REFERENCES "public"."document_versions"("workspace_id","company_id","document_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_provenance_declarations" ADD CONSTRAINT "audit_piece_provenance_declarations_pdf_fk" FOREIGN KEY ("workspace_id","company_id","document_id","version_id","representation_id") REFERENCES "public"."document_pdfs"("workspace_id","company_id","document_id","version_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_provenance_declarations" ADD CONSTRAINT "audit_piece_provenance_declarations_docx_source_fk" FOREIGN KEY ("workspace_id","company_id","project_id","docx_source_id") REFERENCES "public"."dossier_analysis_sources"("workspace_id","company_id","project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_provenance_declarations" ADD CONSTRAINT "audit_piece_provenance_declarations_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_readings" ADD CONSTRAINT "audit_piece_readings_project_fk" FOREIGN KEY ("workspace_id","company_id","project_id") REFERENCES "public"."projects"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_readings" ADD CONSTRAINT "audit_piece_readings_version_fk" FOREIGN KEY ("workspace_id","company_id","document_id","version_id") REFERENCES "public"."document_versions"("workspace_id","company_id","document_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_readings" ADD CONSTRAINT "audit_piece_readings_pdf_fk" FOREIGN KEY ("workspace_id","company_id","document_id","version_id","representation_id") REFERENCES "public"."document_pdfs"("workspace_id","company_id","document_id","version_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_piece_readings" ADD CONSTRAINT "audit_piece_readings_docx_source_fk" FOREIGN KEY ("workspace_id","company_id","project_id","docx_source_id") REFERENCES "public"."dossier_analysis_sources"("workspace_id","company_id","project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_reading_jobs" ADD CONSTRAINT "audit_reading_jobs_case_fk" FOREIGN KEY ("workspace_id","company_id","case_id") REFERENCES "public"."certification_cases"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_reading_jobs" ADD CONSTRAINT "audit_reading_jobs_project_fk" FOREIGN KEY ("workspace_id","company_id","project_id") REFERENCES "public"."projects"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_reading_step_receipts" ADD CONSTRAINT "audit_reading_step_receipts_job_fk" FOREIGN KEY ("workspace_id","company_id","job_id") REFERENCES "public"."audit_reading_jobs"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_reading_step_receipts" ADD CONSTRAINT "audit_reading_step_receipts_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE FUNCTION audit_assistance_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Agent audit assistance history is immutable.' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_agent_selections_immutable BEFORE UPDATE OR DELETE ON audit_agent_selections FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_reading_step_receipts_immutable BEFORE UPDATE OR DELETE ON audit_reading_step_receipts FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_piece_provenance_declarations_immutable BEFORE UPDATE OR DELETE ON audit_piece_provenance_declarations FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_form_draft_fields_immutable BEFORE UPDATE OR DELETE ON audit_form_draft_fields FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_draft_field_reviews_immutable BEFORE UPDATE OR DELETE ON audit_draft_field_reviews FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_assistance_events_immutable BEFORE UPDATE OR DELETE ON audit_assistance_events FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_agent_interactions_immutable BEFORE UPDATE OR DELETE ON audit_agent_interactions FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
--> statement-breakpoint
CREATE FUNCTION audit_piece_reading_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The one permitted rewrite: a failed reading, which has no passage a
  -- citation could name, read once more under the same identity.
  IF OLD.state = 'failed'
     AND NEW.attempts = OLD.attempts + 1
     AND (to_jsonb(NEW) - ARRAY['state', 'units_total', 'units_readable', 'issues', 'passages', 'read_at', 'attempts'])
       = (to_jsonb(OLD) - ARRAY['state', 'units_total', 'units_readable', 'issues', 'passages', 'read_at', 'attempts']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A piece reading is never rewritten; a new identity is read instead.' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_piece_readings_immutable BEFORE UPDATE ON audit_piece_readings FOR EACH ROW EXECUTE FUNCTION audit_piece_reading_immutable();
--> statement-breakpoint
CREATE FUNCTION audit_form_draft_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Agent form drafts are conserved.' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'in_review'
     OR NEW.revision < OLD.revision
     OR (to_jsonb(NEW) - ARRAY['revision', 'status', 'applied_case_revision', 'applied_at', 'applied_by'])
        IS DISTINCT FROM
        (to_jsonb(OLD) - ARRAY['revision', 'status', 'applied_case_revision', 'applied_at', 'applied_by']) THEN
    RAISE EXCEPTION 'Only an in-review draft advances its review state.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_form_drafts_guard BEFORE UPDATE OR DELETE ON audit_form_drafts FOR EACH ROW EXECUTE FUNCTION audit_form_draft_guard();
--> statement-breakpoint
CREATE FUNCTION audit_improvement_rule_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Improvement Rules are conserved.' USING ERRCODE = '23514';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'source_review_ids'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status', 'source_review_ids'])
     OR NOT (NEW.source_review_ids @> OLD.source_review_ids) THEN
    RAISE EXCEPTION 'An Improvement Rule changes only by a decision or a new supporting correction.' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'suggested' AND NEW.status IN ('active', 'dismissed'))
       OR (OLD.status = 'active' AND NEW.status = 'disabled')
       OR (OLD.status = 'disabled' AND NEW.status = 'active')) THEN
    RAISE EXCEPTION 'An Improvement Rule moves only from suggested to active or dismissed, and between active and disabled.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_improvement_rules_guard BEFORE UPDATE OR DELETE ON audit_improvement_rules FOR EACH ROW EXECUTE FUNCTION audit_improvement_rule_guard();
--> statement-breakpoint
CREATE TRIGGER audit_improvement_rule_decisions_immutable BEFORE UPDATE OR DELETE ON audit_improvement_rule_decisions FOR EACH ROW EXECUTE FUNCTION audit_assistance_history_immutable();
