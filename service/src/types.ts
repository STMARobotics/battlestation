export interface WorkspaceRecord {
  workspace: Record<string, unknown>;
  stateJson: string;
  revision: number;
}

export interface SessionIdentity {
  id: string;
  email: string;
  name: string;
  hostedDomain: string;
}

export interface StoredSession {
  identity: SessionIdentity;
  expires: number;
}

export interface OAuthState {
  verifier: string;
  nonce: string;
  returnTo: "/" | "/?admin=1";
  expires: number;
}

export interface BattleStationStore {
  readonly stage: string;
  loadWorkspace(): Promise<WorkspaceRecord | null>;
  saveWorkspace(
    baseRevision: number,
    stateJson: string,
  ): Promise<WorkspaceRecord>;
  getSession(tokenHash: string): Promise<StoredSession | null>;
  putSession(
    tokenHash: string,
    session: StoredSession,
  ): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  putOAuthState(stateHash: string, value: OAuthState): Promise<void>;
  consumeOAuthState(stateHash: string, now: number): Promise<OAuthState | null>;
}

export interface ServiceEnvironment {
  STAGE: string;
  ALLOWED_ORIGIN: string;
  ALLOWED_DOMAIN: string;
  ADMIN_EMAILS: string[];
  LEAD_EMAILS: string[];
  VIEWER_EMAILS: string[];
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET_PARAMETER?: string;
  ONSHAPE_PARAMETER?: string;
  ONSHAPE_ACCESS_KEY?: string;
  ONSHAPE_SECRET_KEY?: string;
  ONSHAPE_SOURCE_URLS?: string;
  ONSHAPE_BASE_URL?: string;
  LOCAL?: boolean;
}

export interface AuthenticatedUser extends SessionIdentity {
  roles: string[];
}
