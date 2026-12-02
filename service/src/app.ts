import { SSMClient } from "@aws-sdk/client-ssm";
import { googleAuthentication } from "./auth.js";
import { createHostedApi } from "./hosted-api.js";
import { onshapeEnvironment, parameterReader } from "./parameters.js";
import type {
  AuthenticatedUser,
  BattleStationStore,
  ServiceEnvironment,
  SessionIdentity,
} from "./types.js";

const csv = (value: string | undefined) =>
  String(value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

export function environment(source: NodeJS.ProcessEnv = process.env): ServiceEnvironment {
  const stage = source.DEPLOYMENT_STAGE ?? "local";
  if (!["local", "preview", "production"].includes(stage)) {
    throw new Error("Choose an explicit deployment stage.");
  }
  const allowedOrigin = source.ALLOWED_ORIGIN ?? "http://127.0.0.1:7028";
  const origin = new URL(allowedOrigin);
  if (origin.origin !== allowedOrigin || (!["http:", "https:"].includes(origin.protocol))) {
    throw new Error("ALLOWED_ORIGIN must be an origin URL.");
  }
  return {
    STAGE: stage,
    ALLOWED_ORIGIN: allowedOrigin,
    ALLOWED_DOMAIN: source.ALLOWED_DOMAIN ?? "stmarobotics.org",
    ADMIN_EMAILS: csv(
      source.ADMIN_EMAILS ?? (stage === "local" ? "admin@localhost.test" : ""),
    ),
    LEAD_EMAILS: csv(source.LEAD_EMAILS),
    VIEWER_EMAILS: csv(source.VIEWER_EMAILS),
    GOOGLE_CLIENT_ID: source.GOOGLE_CLIENT_ID ?? "",
    ...(source.GOOGLE_CLIENT_SECRET_PARAMETER
      ? { GOOGLE_CLIENT_SECRET_PARAMETER: source.GOOGLE_CLIENT_SECRET_PARAMETER }
      : {}),
    ...(source.ONSHAPE_PARAMETER
      ? { ONSHAPE_PARAMETER: source.ONSHAPE_PARAMETER }
      : {}),
    ...(source.ONSHAPE_ACCESS_KEY
      ? { ONSHAPE_ACCESS_KEY: source.ONSHAPE_ACCESS_KEY }
      : {}),
    ...(source.ONSHAPE_SECRET_KEY
      ? { ONSHAPE_SECRET_KEY: source.ONSHAPE_SECRET_KEY }
      : {}),
    ...(source.ONSHAPE_SOURCE_URLS
      ? { ONSHAPE_SOURCE_URLS: source.ONSHAPE_SOURCE_URLS }
      : {}),
    ...(source.ONSHAPE_BASE_URL
      ? { ONSHAPE_BASE_URL: source.ONSHAPE_BASE_URL }
      : {}),
    LOCAL: stage === "local",
  };
}

export interface ServiceOptions {
  store: BattleStationStore;
  env?: ServiceEnvironment;
  localIdentity?: SessionIdentity;
  readParameter?: (name: string) => Promise<string>;
  fetcher?: typeof fetch;
}

export function createService(options: ServiceOptions): (request: Request) => Promise<Response> {
  const env = options.env ?? environment();
  const readParameter =
    options.readParameter ??
    parameterReader(
      new SSMClient({ region: process.env.AWS_REGION ?? "us-east-2" }),
      "frc7028-manufacturing",
      env.STAGE,
    );
  const authentication =
    env.LOCAL
      ? null
      : googleAuthentication({
          env,
          store: options.store,
          readParameter,
          fetcher: options.fetcher,
        });

  const getUser = async (request: Request): Promise<AuthenticatedUser | null> => {
    const identity = env.LOCAL ? options.localIdentity ?? null : await authentication!.user(request);
    if (!identity) return null;
    const row = await options.store.loadWorkspace();
    const students = Array.isArray(row?.workspace.students)
      ? row.workspace.students
      : [];
    const linked = students.some(
      (student) =>
        student &&
        typeof student === "object" &&
        student !== null &&
        "active" in student &&
        student.active === true &&
        "email" in student &&
        typeof student.email === "string" &&
        student.email.trim().toLowerCase() === identity.email,
    );
    return { ...identity, roles: linked ? ["member"] : [] };
  };

  const api = createHostedApi({
    getUser,
    getStore: () => options.store,
    getEnv: () => ({
      ...env,
      ADMIN_EMAILS: env.ADMIN_EMAILS.join(","),
      LEAD_EMAILS: env.LEAD_EMAILS.join(","),
      VIEWER_EMAILS: env.VIEWER_EMAILS.join(","),
    }),
    getOnshapeEnv: () => onshapeEnvironment(env, readParameter),
  });

  return async (request: Request) => {
    const authResult = authentication
      ? await authentication.handle(request)
      : request.url.endsWith("/api/auth/logout")
        ? new Response(JSON.stringify({ signedOut: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          })
        : null;
    return authResult ?? api(request);
  };
}
