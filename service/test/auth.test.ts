import { describe, expect, it } from "vitest";
import { googleAuthentication, verifyGoogleClaims } from "../src/auth.js";
import type { BattleStationStore, OAuthState, SessionIdentity, StoredSession } from "../src/types.js";

const env = {
  STAGE: "preview" as const,
  ALLOWED_ORIGIN: "https://manufacturing-preview.7028robotics.com",
  ALLOWED_DOMAIN: "stmarobotics.org",
  ADMIN_EMAILS: ["approved@gmail.com"],
  LEAD_EMAILS: [],
  VIEWER_EMAILS: [],
  GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET_PARAMETER: "/frc7028-manufacturing/preview/google-client-secret",
};

class MemoryStore implements BattleStationStore {
  stage = "preview";
  sessions = new Map<string, StoredSession>();
  oauth = new Map<string, OAuthState>();
  async loadWorkspace() { return null; }
  async saveWorkspace(): Promise<never> { throw new Error("unused"); }
  async getSession(key: string) { return this.sessions.get(key) ?? null; }
  async putSession(key: string, value: StoredSession) { this.sessions.set(key, value); }
  async deleteSession(key: string) { this.sessions.delete(key); }
  async putOAuthState(key: string, value: OAuthState) { this.oauth.set(key, value); }
  async consumeOAuthState(key: string, now: number) {
    const value = this.oauth.get(key);
    if (!value || value.expires <= now) return null;
    this.oauth.delete(key);
    return value;
  }
}

const claims = (nonce: string) => ({
  sub: "subject",
  email: "member@stmarobotics.org",
  email_verified: true,
  hd: "stmarobotics.org",
  iss: "https://accounts.google.com",
  aud: env.GOOGLE_CLIENT_ID,
  exp: Date.now() / 1000 + 3600,
  nonce,
  name: "Member",
});

describe("Google authentication", () => {
  it("validates Workspace and configured Gmail exceptions but rejects lookalikes", () => {
    expect(verifyGoogleClaims(claims("nonce"), env, "nonce").email).toBe(
      "member@stmarobotics.org",
    );
    expect(
      verifyGoogleClaims(
        { ...claims("nonce"), email: "approved@gmail.com", hd: undefined },
        env,
        "nonce",
      ).email,
    ).toBe("approved@gmail.com");
    expect(() =>
      verifyGoogleClaims(
        { ...claims("nonce"), email: "other@gmail.com", hd: undefined },
        env,
        "nonce",
      ),
    ).toThrow();
  });

  it("binds state, PKCE and nonce, uses an opaque cookie, and revokes on logout", async () => {
    const store = new MemoryStore();
    let nonce = "";
    const auth = googleAuthentication({
      env,
      store,
      readParameter: async () => "server-only",
      fetcher: async () => Response.json({ id_token: "id-token" }),
      verifier: {
        verifyIdToken: async () => ({
          getPayload: () => {
            return claims(nonce);
          },
        }),
      } as never,
    });
    const started = await auth.handle(
      new Request(`${env.ALLOWED_ORIGIN}/api/auth/start?admin=1`),
    );
    const location = new URL(started!.headers.get("location")!);
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    const state = location.searchParams.get("state")!;
    nonce = [...store.oauth.values()][0]!.nonce;
    const stateCookie = started!.headers.getSetCookie()[0].split(";")[0];
    const callback = new Request(
      `${env.ALLOWED_ORIGIN}/api/auth/callback?${new URLSearchParams({ state, code: "code" })}`,
      { headers: { cookie: stateCookie } },
    );
    const completed = await auth.handle(callback);
    expect(completed!.status).toBe(303);
    expect(completed!.headers.get("location")).toBe("/?admin=1");
    const sessionCookie = completed!.headers
      .getSetCookie()
      .find((value) => value.includes("-session="))!;
    expect(sessionCookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    expect(sessionCookie).not.toContain("@stmarobotics");
    expect(store.oauth.size).toBe(0);
    const sessionRequest = new Request(`${env.ALLOWED_ORIGIN}/api/session`, {
      headers: { cookie: sessionCookie.split(";")[0] },
    });
    expect((await auth.user(sessionRequest))?.email).toBe("member@stmarobotics.org");
    await auth.handle(
      new Request(`${env.ALLOWED_ORIGIN}/api/auth/logout`, {
        method: "POST",
        headers: {
          cookie: sessionCookie.split(";")[0],
          origin: env.ALLOWED_ORIGIN,
        },
      }),
    );
    expect(await auth.user(sessionRequest)).toBeNull();
  });
});
