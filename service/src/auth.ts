import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import type {
  BattleStationStore,
  ServiceEnvironment,
  SessionIdentity,
} from "./types.js";

const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const randomToken = () => randomBytes(32).toString("base64url");

function equal(left: unknown, right: unknown): boolean {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function emailList(values: string[]): Set<string> {
  return new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean));
}

export function verifyGoogleClaims(
  payload: Record<string, unknown> | undefined,
  env: ServiceEnvironment,
  nonce: string,
  now = Date.now(),
): SessionIdentity {
  const email =
    typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
  const workspace =
    payload?.hd === env.ALLOWED_DOMAIN &&
    email.endsWith(`@${env.ALLOWED_DOMAIN}`);
  const approvedException =
    email.endsWith("@gmail.com") && emailList(env.ADMIN_EMAILS).has(email);
  if (
    !payload ||
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    payload.email_verified !== true ||
    !["accounts.google.com", "https://accounts.google.com"].includes(
      String(payload.iss),
    ) ||
    payload.aud !== env.GOOGLE_CLIENT_ID ||
    !Number.isFinite(payload.exp) ||
    Number(payload.exp) <= now / 1000 ||
    !equal(payload.nonce, nonce) ||
    (!workspace && !approvedException)
  ) {
    throw new Error("Google identity could not be verified.");
  }
  return {
    id: `google:${payload.sub}`,
    email,
    hostedDomain: typeof payload.hd === "string" ? payload.hd : "",
    name:
      typeof payload.name === "string"
        ? payload.name.slice(0, 200)
        : email,
  };
}

export interface Authentication {
  handle(request: Request): Promise<Response | null>;
  user(request: Request): Promise<SessionIdentity | null>;
}

export function googleAuthentication(options: {
  env: ServiceEnvironment;
  store: BattleStationStore;
  readParameter: (name: string) => Promise<string>;
  fetcher?: typeof fetch;
  verifier?: OAuth2Client;
  now?: () => number;
}): Authentication {
  const { env, store } = options;
  const fetcher = options.fetcher ?? fetch;
  const verifier = options.verifier ?? new OAuth2Client();
  const now = options.now ?? Date.now;
  const origin = new URL(env.ALLOWED_ORIGIN);
  if (
    origin.protocol !== "https:" ||
    origin.origin !== env.ALLOWED_ORIGIN ||
    !env.ALLOWED_DOMAIN
  ) {
    throw new Error("Configure the public HTTPS origin and Workspace domain.");
  }
  const prefix =
    env.STAGE === "production"
      ? "__Host-7028-manufacturing"
      : `__Host-7028-manufacturing-${env.STAGE}`;
  const sessionName = `${prefix}-session`;
  const stateName = `${prefix}-oauth`;

  const cookieValue = (request: Request, name: string) => {
    const entry = request.headers
      .get("cookie")
      ?.split(";")
      .map((value) => value.trim())
      .find((value) => value.startsWith(`${name}=`));
    return entry?.slice(name.length + 1);
  };
  const cookie = (name: string, value: string, age: number) =>
    `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
  const reply = (body: unknown, status = 200, cookies: string[] = []) => {
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      vary: "Cookie",
      "referrer-policy": "no-referrer",
    });
    for (const value of cookies) headers.append("set-cookie", value);
    return new Response(JSON.stringify(body), { status, headers });
  };
  const redirect = (url: string, cookies: string[] = []) => {
    const response = new Response(null, {
      status: 303,
      headers: new Headers(),
    });
    response.headers.set("location", url);
    response.headers.set("cache-control", "no-store");
    for (const value of cookies) response.headers.append("set-cookie", value);
    return response;
  };

  async function user(request: Request): Promise<SessionIdentity | null> {
    const token = cookieValue(request, sessionName);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const saved = await store.getSession(tokenHash(token));
    if (
      !saved ||
      saved.expires <= Math.floor(now() / 1000) ||
      !saved.identity.id.startsWith("google:")
    ) {
      return null;
    }
    const email = saved.identity.email;
    if (
      saved.identity.hostedDomain !== env.ALLOWED_DOMAIN &&
      !(email.endsWith("@gmail.com") && emailList(env.ADMIN_EMAILS).has(email))
    ) {
      return null;
    }
    return saved.identity;
  }

  return {
    user,
    async handle(request) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith("/api/auth/")) return null;
      const expected =
        url.pathname === "/api/auth/logout" ? "POST" : "GET";
      if (request.method !== expected) return reply({ error: "Method not allowed." }, 405);
      if (
        url.pathname === "/api/auth/logout" &&
        request.headers.get("origin") !== origin.origin
      ) {
        return reply({ error: "Open the app before signing out." }, 403);
      }
      try {
        if (url.pathname === "/api/auth/start") {
          if (
            !env.GOOGLE_CLIENT_ID.endsWith(".apps.googleusercontent.com") ||
            !env.GOOGLE_CLIENT_SECRET_PARAMETER
          ) {
            return reply({ error: "Google sign-in is not configured yet." }, 503);
          }
          const state = randomToken();
          const verifierValue = randomToken();
          const nonce = randomToken();
          const age = 600;
          await store.putOAuthState(tokenHash(state), {
            verifier: verifierValue,
            nonce,
            returnTo: url.searchParams.get("admin") === "1" ? "/?admin=1" : "/",
            expires: Math.floor(now() / 1000) + age,
          });
          const target = new URL("https://accounts.google.com/o/oauth2/v2/auth");
          target.search = new URLSearchParams({
            client_id: env.GOOGLE_CLIENT_ID,
            redirect_uri: `${origin.origin}/api/auth/callback`,
            response_type: "code",
            scope: "openid email profile",
            state,
            nonce,
            code_challenge: createHash("sha256")
              .update(verifierValue)
              .digest("base64url"),
            code_challenge_method: "S256",
            hd: env.ALLOWED_DOMAIN,
            prompt: "select_account",
          }).toString();
          return redirect(target.toString(), [cookie(stateName, state, age)]);
        }
        if (url.pathname === "/api/auth/callback") {
          const clear = cookie(stateName, "", 0);
          const state = url.searchParams.get("state");
          if (
            !state ||
            !/^[A-Za-z0-9_-]{43}$/.test(state) ||
            !equal(state, cookieValue(request, stateName))
          ) {
            return reply({ error: "Sign-in expired. Start Google sign-in again." }, 401, [clear]);
          }
          const pending = await store.consumeOAuthState(
            tokenHash(state),
            Math.floor(now() / 1000),
          );
          const code = url.searchParams.get("code");
          if (!pending || url.searchParams.has("error") || !code) {
            return reply({ error: "Sign-in expired or cancelled. Try again." }, 401, [clear]);
          }
          const tokenResponse = await fetcher("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              client_id: env.GOOGLE_CLIENT_ID,
              client_secret: await options.readParameter(
                env.GOOGLE_CLIENT_SECRET_PARAMETER!,
              ),
              code,
              code_verifier: pending.verifier,
              grant_type: "authorization_code",
              redirect_uri: `${origin.origin}/api/auth/callback`,
            }),
            signal: AbortSignal.timeout(10_000),
          });
          if (!tokenResponse.ok) {
            return reply({ error: "Google sign-in could not be verified. Try again." }, 401, [clear]);
          }
          const tokens = (await tokenResponse.json()) as { id_token?: string };
          if (!tokens.id_token) throw new Error("Google did not return an ID token.");
          const ticket = await verifier.verifyIdToken({
            idToken: tokens.id_token,
            audience: env.GOOGLE_CLIENT_ID,
          });
          const identity = verifyGoogleClaims(
            ticket.getPayload() as Record<string, unknown> | undefined,
            env,
            pending.nonce,
            now(),
          );
          const token = randomToken();
          const age = 7 * 24 * 60 * 60;
          await store.putSession(tokenHash(token), {
            identity,
            expires: Math.floor(now() / 1000) + age,
          });
          const old = cookieValue(request, sessionName);
          if (old) await store.deleteSession(tokenHash(old));
          return redirect(pending.returnTo, [
            clear,
            cookie(sessionName, token, age),
          ]);
        }
        if (url.pathname === "/api/auth/logout") {
          const token = cookieValue(request, sessionName);
          if (token) await store.deleteSession(tokenHash(token));
          return reply({ signedOut: true }, 200, [
            cookie(sessionName, "", 0),
            cookie(stateName, "", 0),
          ]);
        }
        return reply({ error: "Not found." }, 404);
      } catch {
        return reply(
          { error: "Google sign-in is temporarily unavailable. Try again." },
          503,
          [cookie(stateName, "", 0)],
        );
      }
    },
  };
}
