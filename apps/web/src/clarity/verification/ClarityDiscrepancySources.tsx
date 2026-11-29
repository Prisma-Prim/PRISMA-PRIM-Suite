import { useEffect, useState } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import { createAuthenticatedApiClient } from '../../api/authenticated-api-client';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { detail, inventory } from '../../dossier-analysis/analysis-response';
import { SourcePassage, type Passage } from './SourcePassage';
import { useVerificationCopy } from './verification.copy';

export type DiscrepancyEvidenceReader = Readonly<{
  identity: BrowserIdentity;
  companyId: string;
  projectId: string;
  scope: string;
}>;

export type ComparedSource = Readonly<{
  title: string;
  value: string;
  detail: string | null;
  document?: { documentId: string; versionId: string; locator?: string };
  original?: { label: string; open: () => void; disabled: boolean };
}>;

function exactPassage(
  run: ReturnType<typeof detail>,
  side: ComparedSource,
): Passage | undefined {
  const { document, value } = side;
  if (!document?.locator || !value) return undefined;
  // A manual location can be written as “page 1” while extraction uses “page:1”.
  const locator = document.locator
    .trim()
    .replace(/^page\s+(\d+)$/iu, 'page:$1');
  const passages = run.sources
    .filter(
      (source) =>
        source.documentId === document.documentId &&
        source.documentVersionId === document.versionId,
    )
    .flatMap((source) =>
      source.extraction.passages.filter(
        (passage) => passage.locator === locator,
      ),
    );
  if (passages.length !== 1) return undefined;
  const [passage] = passages;
  if (!passage) return undefined;
  const start = passage.text.indexOf(value);
  if (start < 0 || passage.text.indexOf(value, start + 1) >= 0)
    return undefined;
  return { text: passage.text, span: { start, end: start + value.length } };
}

export function ClarityDiscrepancySources({
  reader,
  sides,
}: Readonly<{
  reader?: DiscrepancyEvidenceReader;
  sides: readonly [ComparedSource, ComparedSource];
}>) {
  const t = useVerificationCopy();
  const key = JSON.stringify([
    reader?.scope,
    ...sides.map(({ document, value }) => [document, value]),
  ]);
  const operation = useScopedOperation(key);
  const [read, setRead] = useState<{
    key: string;
    passages: (Passage | undefined)[];
  }>();
  useEffect(() => {
    if (!reader || !sides.some(({ document }) => document?.locator)) return;
    const signal = operation.begin();
    if (!signal) return;
    const { identity, companyId, projectId } = reader;
    const base = `/projects/${encodeURIComponent(projectId)}/dossier-analysis`;
    const request = {
      companyContextId: companyId,
      signal,
      cache: 'no-store' as const,
    };
    void (async () => {
      try {
        const client = await createAuthenticatedApiClient(identity);
        if (signal.aborted) return;
        const list = await client.request(base, request);
        if (signal.aborted || list.status !== 'ok') return;
        const latest = inventory(list.value).runs.find((item) => !item.stale);
        if (!latest) return;
        const response = await client.request(
          `${base}/runs/${encodeURIComponent(latest.id)}`,
          request,
        );
        if (signal.aborted || response.status !== 'ok') return;
        const run = detail(response.value);
        if (
          run.stale ||
          run.id !== latest.id ||
          run.snapshotHash !== latest.snapshotHash
        )
          return;
        setRead({
          key,
          passages: sides.map((side) => exactPassage(run, side)),
        });
      } catch {
        // The Case's recorded values and attachment access remain independent.
      }
    })();
    return () => operation.retire();
  }, [operation]);

  return (
    <div className="clarity-discrepancy-sources">
      {sides.map((side, index) => {
        const excerpt = read?.key === key ? read.passages[index] : undefined;
        return (
          <div key={index}>
            <SourcePassage
              title={side.title}
              locator={side.detail ?? undefined}
              tone={index === 0 ? 'first' : 'second'}
              marker={index === 0 ? 'A' : 'B'}
              passage={
                excerpt ?? {
                  text: side.value,
                  span: { start: 0, end: side.value.length },
                }
              }
              original={side.original}
            />
            {side.document && !excerpt && (
              <p className="clarity-discrepancy-source-note">
                {t('noDocumentText')}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
