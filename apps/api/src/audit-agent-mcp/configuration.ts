const INVALID_CONFIGURATION =
  'Audit agent MCP configuration is invalid or incomplete.';
/** Loopback hosts plain HTTP may reach: numeric, or the localhost name. */
const LOOPBACK_HOSTS = ['127.0.0.1', '[::1]', 'localhost'];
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
 * loopback development API only, with the API's deterministic test identity
 * headers. Never both.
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

/** Names the variable to fix; never its value, which may be a credential. */
export class AuditAgentConfigurationError extends Error {
  constructor(readonly variable: string) {
    super(`${INVALID_CONFIGURATION} Check ${variable}.`);
  }
}

function invalid(variable: string): never {
  throw new AuditAgentConfigurationError(variable);
}

function optionalLabel(
  environment: Environment,
  variable: string,
): string | null {
  const value = environment[variable];
  if (value === undefined) return null;
  if (!DECLARED_LABEL.test(value)) invalid(variable);
  return value;
}

/** A declared label from free text: disallowed characters become '-'. */
export function declaredLabel(value: string): string | null {
  const label = value.replace(/[^A-Za-z\d._:/-]/gu, '-').slice(0, 64);
  return DECLARED_LABEL.test(label) ? label : null;
}

const ORIGIN = 'PRISMA_AUDIT_AGENT_API_ORIGIN';

function readOrigin(origin: string | undefined) {
  if (!origin) invalid(ORIGIN);
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    invalid(ORIGIN);
  }
  const loopbackHttp =
    url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !loopbackHttp) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    invalid(ORIGIN);
  return { apiOrigin: url.origin, loopbackHttp };
}

function readCredential(
  environment: Environment,
  loopbackHttp: boolean,
): AuditAgentCredential {
  const token = environment.PRISMA_AUDIT_AGENT_BEARER_TOKEN;
  const subject = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT;
  const provider = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER;
  const displayName = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME;
  const email = environment.PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL;
  if (subject === undefined) {
    // A stray demonstration setting needs its subject, or must go.
    if (
      provider !== undefined ||
      displayName !== undefined ||
      email !== undefined
    )
      invalid('PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT');
    if (token === undefined || token.length > 8192 || !BEARER_TOKEN.test(token))
      invalid('PRISMA_AUDIT_AGENT_BEARER_TOKEN');
    return { kind: 'bearer', token };
  }
  const demoProvider = provider ?? 'deterministic-test';
  // Exactly one identity: a bearer token beside the demonstration one is refused.
  if (token !== undefined) invalid('PRISMA_AUDIT_AGENT_BEARER_TOKEN');
  if (!loopbackHttp) invalid(ORIGIN);
  if (!DEMO_SUBJECT.test(subject))
    invalid('PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT');
  if (!DEMO_PROVIDER.test(demoProvider))
    invalid('PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER');
  if (displayName === undefined || !DEMO_DISPLAY_NAME.test(displayName))
    invalid('PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME');
  if (email === undefined || email.length > 254 || !DEMO_EMAIL.test(email))
    invalid('PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL');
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
  if (!workspaceId || !CONTEXT_UUID.test(workspaceId))
    invalid('PRISMA_AUDIT_AGENT_WORKSPACE_ID');
  const companyId = environment.PRISMA_AUDIT_AGENT_COMPANY_ID;
  if (!companyId || !CONTEXT_UUID.test(companyId))
    invalid('PRISMA_AUDIT_AGENT_COMPANY_ID');
  const { apiOrigin, loopbackHttp } = readOrigin(environment[ORIGIN]);
  return {
    apiOrigin,
    workspaceId: workspaceId.toLowerCase(),
    companyId: companyId.toLowerCase(),
    credential: readCredential(environment, loopbackHttp),
    clientLabel: optionalLabel(environment, 'PRISMA_AUDIT_AGENT_CLIENT_LABEL'),
    modelLabel: optionalLabel(environment, 'PRISMA_AUDIT_AGENT_MODEL_LABEL'),
  };
}
