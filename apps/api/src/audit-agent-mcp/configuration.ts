const INVALID_CONFIGURATION =
  'Audit agent MCP configuration is invalid or incomplete.';
const CONTEXT_UUID =
  /^[\da-f]{8}-[\da-f]{4}-[1-5][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu;
const BEARER_TOKEN = /^[A-Za-z\d._~+/-]+=*$/u;
const DECLARED_LABEL = /^[A-Za-z\d._:/-]{1,64}$/u;
const DEMO_PROVIDER = /^[A-Za-z\d._-]{1,64}$/u;
const DEMO_SUBJECT = /^[A-Za-z\d._:@-]{1,128}$/u;
// HTTP header values are byte strings: printable ASCII keeps the local
// demonstration identity transportable and free of header injection.
const DEMO_DISPLAY_NAME = /^[\x21-\x7e](?:[\x20-\x7e]{0,118}[\x21-\x7e])?$/u;
const DEMO_EMAIL = /^[A-Za-z\d._%+-]{1,64}@[A-Za-z\d.-]{1,189}$/u;

/**
 * The agent authenticates either with a PRISMA bearer credential or, against a
 * numeric-loopback development API only, with the API's deterministic test
 * identity headers. Never both.
 */
export type AuditAgentCredential =
  | { readonly kind: 'bearer'; readonly token: string }
  | {
      readonly kind: 'local-demo';
      readonly provider: string;
      readonly subject: string;
      readonly displayName: string;
      readonly email: string;
    };

export interface AuditAgentMcpConfiguration {
  readonly apiOrigin: string;
  readonly workspaceId: string;
  readonly companyId: string;
  readonly credential: AuditAgentCredential;
  /** Declared labels are stored by PRISMA as declarations; they grant nothing. */
  readonly clientLabel: string | null;
  readonly modelLabel: string | null;
}

type Environment = Readonly<Record<string, string | undefined>>;

function invalid(): never {
  throw new Error(INVALID_CONFIGURATION);
}

function optionalLabel(value: string | undefined): string | null {
  if (value === undefined) return null;
  if (!DECLARED_LABEL.test(value)) invalid();
  return value;
}

function readOrigin(origin: string | undefined) {
  if (!origin) invalid();
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    invalid();
  }
  const numericLoopbackHttp =
    url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !numericLoopbackHttp) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    invalid();
  return { apiOrigin: url.origin, numericLoopbackHttp };
}

function readCredential(
  environment: Environment,
  numericLoopbackHttp: boolean,
): AuditAgentCredential {
  const token = environment.PRISMA_AUDIT_AGENT_BEARER_TOKEN;
  const subject = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT;
  const provider = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER;
  const displayName = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME;
  const email = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL;
  if (subject === undefined) {
    if (
      provider !== undefined ||
      displayName !== undefined ||
      email !== undefined ||
      token === undefined ||
      token.length > 8192 ||
      !BEARER_TOKEN.test(token)
    )
      invalid();
    return { kind: 'bearer', token };
  }
  const demoProvider = provider ?? 'deterministic-test';
  if (
    token !== undefined ||
    !numericLoopbackHttp ||
    !DEMO_SUBJECT.test(subject) ||
    !DEMO_PROVIDER.test(demoProvider) ||
    displayName === undefined ||
    !DEMO_DISPLAY_NAME.test(displayName) ||
    email === undefined ||
    email.length > 254 ||
    !DEMO_EMAIL.test(email)
  )
    invalid();
  return {
    kind: 'local-demo',
    provider: demoProvider,
    subject,
    displayName,
    email,
  };
}

/** Only operator configuration may select the upstream or authenticated context. */
export function readAuditAgentMcpConfiguration(
  environment: Environment,
): AuditAgentMcpConfiguration {
  const workspaceId = environment.PRISMA_AUDIT_AGENT_WORKSPACE_ID;
  const companyId = environment.PRISMA_AUDIT_AGENT_COMPANY_ID;
  if (
    !workspaceId ||
    !CONTEXT_UUID.test(workspaceId) ||
    !companyId ||
    !CONTEXT_UUID.test(companyId)
  )
    invalid();
  const { apiOrigin, numericLoopbackHttp } = readOrigin(
    environment.PRISMA_AUDIT_AGENT_API_ORIGIN,
  );
  return {
    apiOrigin,
    workspaceId: workspaceId.toLowerCase(),
    companyId: companyId.toLowerCase(),
    credential: readCredential(environment, numericLoopbackHttp),
    clientLabel: optionalLabel(environment.PRISMA_AUDIT_AGENT_CLIENT_LABEL),
    modelLabel: optionalLabel(environment.PRISMA_AUDIT_AGENT_MODEL_LABEL),
  };
}
