import './certification.css';
import { useMemo } from 'react';
import { ClarityCertification } from '../clarity/certification/ClarityCertification';
import {
  certificationAuthority,
  certificationContextKey,
} from './certification-access';
import type { CertificationWorkspaceProps } from './use-certification-registry';

export type { CertificationWorkspaceProps } from './use-certification-registry';

/**
 * The Project's Certification Cases. Identity, Project and every captured
 * Certification grant key the owner, so a change retires drafts, retry
 * intents and late replies of the previous authority. The Case page shows
 * the owner one step at a time (#1538).
 */
export function CertificationWorkspace(props: CertificationWorkspaceProps) {
  const identityScope = useMemo(() => crypto.randomUUID(), [props.identity]);
  if (!certificationAuthority(props.actor).read) return null;
  const scope = JSON.stringify([
    identityScope,
    props.projectId,
    certificationContextKey(props.actor),
  ]);
  return <ClarityCertification key={scope} scope={scope} {...props} />;
}
