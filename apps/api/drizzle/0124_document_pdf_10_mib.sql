-- A native Document PDF may hold up to 10 MiB (ADR 0008, bound amendment). Existing rows already satisfy the wider check.
ALTER TABLE "document_pdfs" DROP CONSTRAINT "document_pdfs_content_check";--> statement-breakpoint
ALTER TABLE "document_pdfs" ADD CONSTRAINT "document_pdfs_content_check" CHECK ("document_pdfs"."upload_revision" >= 2 AND "document_pdfs"."size" BETWEEN 1 AND 10485760 AND octet_length("document_pdfs"."content") = "document_pdfs"."size" AND "document_pdfs"."sha256" ~ '^[a-f0-9]{64}$' AND "document_pdfs"."media_type" = 'application/pdf' AND "document_pdfs"."scan_outcome" = 'clean' AND length("document_pdfs"."scan_engine") BETWEEN 1 AND 200 AND length("document_pdfs"."file_name") BETWEEN 1 AND 120);--> statement-breakpoint
-- The frozen-PDF rule follows the same bound for the SQL callers that rely on its default; its body is unchanged.
CREATE OR REPLACE FUNCTION documents_frozen_pdf(version_row document_versions,pdf_row document_pdfs,maximum_bytes integer DEFAULT 10485760,verify_bytes boolean DEFAULT true) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(
  (version_row).status IN ('official','superseded')
  AND ((pdf_row).workspace_id,(pdf_row).company_id,(pdf_row).document_id,(pdf_row).version_id)=((version_row).workspace_id,(version_row).company_id,(version_row).document_id,(version_row).id)
  AND (pdf_row).scan_outcome='clean' AND (pdf_row).media_type='application/pdf'
  AND (NOT verify_bytes OR ((pdf_row).size BETWEEN 1 AND maximum_bytes
    AND (pdf_row).size=octet_length((pdf_row).content)
    AND (pdf_row).sha256=encode(sha256((pdf_row).content),'hex')))
  AND NOT EXISTS(SELECT 1 FROM document_pdfs later_pdf WHERE (later_pdf.workspace_id,later_pdf.company_id,later_pdf.document_id,later_pdf.version_id)=((pdf_row).workspace_id,(pdf_row).company_id,(pdf_row).document_id,(pdf_row).version_id) AND later_pdf.upload_revision>(pdf_row).upload_revision),false);
$$;
