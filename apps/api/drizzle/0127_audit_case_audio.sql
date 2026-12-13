CREATE TABLE "audit_case_audio_inspections" (
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"clip_id" uuid PRIMARY KEY NOT NULL,
	"clip_start_ms" integer NOT NULL,
	"clip_duration_ms" integer NOT NULL,
	"start_ms" integer NOT NULL,
	"end_ms" integer NOT NULL,
	"pcm_sha256" text NOT NULL,
	CONSTRAINT "audio_valid_inspection" CHECK ("audit_case_audio_inspections"."clip_start_ms" >= 0 AND "audit_case_audio_inspections"."clip_duration_ms" BETWEEN 1 AND 180000 AND "audit_case_audio_inspections"."clip_start_ms" <= 1200000 - "audit_case_audio_inspections"."clip_duration_ms" AND "audit_case_audio_inspections"."start_ms" >= 0 AND "audit_case_audio_inspections"."start_ms" < "audit_case_audio_inspections"."end_ms" AND "audit_case_audio_inspections"."end_ms" <= "audit_case_audio_inspections"."clip_duration_ms" AND "audit_case_audio_inspections"."end_ms" - "audit_case_audio_inspections"."start_ms" <= 30000 AND "audit_case_audio_inspections"."pcm_sha256" ~ '^[0-9a-f]{64}$' AND length("audit_case_audio_inspections"."idempotency_key") BETWEEN 1 AND 200 AND "audit_case_audio_inspections"."fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "audit_case_audio_versions" (
	"workspace_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"actor_membership_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"revision" integer NOT NULL,
	"duration_ms" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"scan_engine" text NOT NULL,
	"scanned_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audio_valid_version" CHECK ("audit_case_audio_versions"."revision" BETWEEN 1 AND 3 AND "audit_case_audio_versions"."duration_ms" BETWEEN 1 AND 1200000 AND octet_length("audit_case_audio_versions"."content") = 44 + 8 * "audit_case_audio_versions"."duration_ms" AND "audit_case_audio_versions"."sha256" = encode(sha256("audit_case_audio_versions"."content"), 'hex') AND "audit_case_audio_versions"."scan_engine" LIKE 'ClamAV %' AND length("audit_case_audio_versions"."idempotency_key") BETWEEN 1 AND 200 AND "audit_case_audio_versions"."fingerprint" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "audit_case_audio_inspections" ADD CONSTRAINT "audio_inspection_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_case_audio_versions" ADD CONSTRAINT "audio_case_fk" FOREIGN KEY ("workspace_id","company_id","case_id") REFERENCES "public"."certification_cases"("workspace_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_case_audio_versions" ADD CONSTRAINT "audio_version_actor_fk" FOREIGN KEY ("workspace_id","actor_membership_id") REFERENCES "public"."workspace_memberships"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "audio_inspection_key" ON "audit_case_audio_inspections" USING btree ("workspace_id","company_id","case_id","actor_membership_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "audio_version_unique" ON "audit_case_audio_versions" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "audio_case_revision" ON "audit_case_audio_versions" USING btree ("workspace_id","company_id","case_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "audio_source_unique" ON "audit_case_audio_versions" USING btree ("workspace_id","company_id","case_id","document_id","version_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "audio_upload_key" ON "audit_case_audio_versions" USING btree ("workspace_id","company_id","case_id","actor_membership_id","idempotency_key");--> statement-breakpoint
ALTER TABLE "audit_case_audio_inspections" ADD CONSTRAINT "audio_inspected_version_fk" FOREIGN KEY ("workspace_id","company_id","case_id","document_id","version_id","sha256") REFERENCES "public"."audit_case_audio_versions"("workspace_id","company_id","case_id","document_id","version_id","sha256") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- No application role should be able to edit bytes, reassign a Case or
-- retroactively expand an observed interval. Corrections append a version.
CREATE FUNCTION audit_case_audio_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'This pilot record is append-only.' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audio_original_immutable BEFORE UPDATE OR DELETE ON audit_case_audio_versions
  FOR EACH ROW EXECUTE FUNCTION audit_case_audio_append_only();
--> statement-breakpoint
CREATE TRIGGER audio_inspection_immutable BEFORE UPDATE OR DELETE ON audit_case_audio_inspections
  FOR EACH ROW EXECUTE FUNCTION audit_case_audio_append_only();
