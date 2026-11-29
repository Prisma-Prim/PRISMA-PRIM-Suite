import { Download, FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCertificationCopy } from '../../certification/certification.copy';
import {
  documentRoleLabel,
  useFileSize,
  type DossierRegister,
} from '../../certification/CertificationDocumentViews';
import type { CertificationRegistry } from '../../certification/use-certification-registry';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityEmptyState } from '../components/ClarityState';
import { ClarityCard } from '../components/ClarityCard';
import { useClarityCertificationCopy } from './clarity-certification.copy';

export function ClarityCaseDocuments({
  registry,
  busy,
  projectSources,
}: {
  registry: CertificationRegistry;
  busy: boolean;
  projectSources: ReactNode;
}) {
  const copy = useClarityCertificationCopy();
  return (
    <>
      {registry.documents.render(busy, (props) => (
        <AttachmentTable {...props} />
      ))}
      {projectSources && (
        <ClarityCard title={copy('projectSources')}>
          <div className="clarity-case-project-sources">{projectSources}</div>
        </ClarityCard>
      )}
    </>
  );
}

function AttachmentTable({
  register,
  download,
}: Parameters<typeof DossierRegister>[0]) {
  const copy = useCertificationCopy();
  const { formatDateTime } = useInterfaceLocale();
  const size = useFileSize();
  if (register.items.length === 0)
    return <ClarityEmptyState title={copy('documentsEmpty')} />;
  return (
    <div className="clarity-table-wrap">
      <table
        className="clarity-table clarity-case-attachments"
        aria-label={copy('documentsTitle')}
      >
        <thead>
          <tr>
            <th scope="col">{copy('documentFile')}</th>
            <th scope="col">{copy('documentRole')}</th>
            <th scope="col">{copy('documentAttachedAt')}</th>
            <th scope="col">{copy('documentDigest')}</th>
            {download && (
              <th scope="col">
                <Download aria-hidden="true" size={16} />
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {register.items.map((item) => (
            <tr key={item.id}>
              <th scope="row">
                <span className="clarity-case-file">
                  <FileText size={16} aria-hidden="true" />
                  {formatMessage(copy('documentVersionOf'), {
                    title: item.sourceTitle,
                    version: item.versionNumber,
                  })}
                </span>
                <small>
                  {item.fileName} · {size(item.sizeBytes)}
                </small>
                {item.note && <small>{item.note}</small>}
              </th>
              <td data-label={copy('documentRole')}>
                <ClarityBadge>
                  {copy(documentRoleLabel(item.role))}
                </ClarityBadge>
              </td>
              <td data-label={copy('documentAttachedAt')}>
                <time dateTime={item.attachedAt}>
                  {formatDateTime(item.attachedAt)}
                </time>
                <small>{item.attachedBy.displayName}</small>
              </td>
              <td data-label={copy('documentDigest')}>
                <details className="certification-digest">
                  <summary title={copy('documentDigestShow')}>
                    <code>{item.sha256.slice(0, 10)}…</code>
                  </summary>
                  <code>{item.sha256}</code>
                </details>
              </td>
              {download && (
                <td className="clarity-case-download">
                  <ClarityButton
                    size="small"
                    variant="quiet"
                    aria-label={formatMessage(copy('documentDownload'), {
                      title: item.sourceTitle,
                      version: item.versionNumber,
                    })}
                    disabled={
                      download.disabled || download.pendingId !== undefined
                    }
                    onClick={() => download.onDownload(item)}
                  >
                    <Download aria-hidden="true" />
                  </ClarityButton>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
