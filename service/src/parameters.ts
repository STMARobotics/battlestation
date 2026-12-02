import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import type { ServiceEnvironment } from "./types.js";

export function parameterReader(
  client: SSMClient,
  appName = "battlestation",
  stage = process.env.DEPLOYMENT_STAGE ?? "production",
  now = Date.now,
): (name: string) => Promise<string> {
  const prefix = `/${appName}/${stage}/`;
  const cache = new Map<string, { value: string; expires: number }>();
  return async (name: string) => {
    if (!name.startsWith(prefix) || name.includes("..")) {
      throw new Error("Invalid SSM parameter configuration.");
    }
    const cached = cache.get(name);
    if (cached && cached.expires > now()) return cached.value;
    const result = await client.send(
      new GetParameterCommand({ Name: name, WithDecryption: true }),
    );
    if (!result.Parameter?.Value) throw new Error("Server secret is not configured.");
    cache.set(name, { value: result.Parameter.Value, expires: now() + 300_000 });
    return result.Parameter.Value;
  };
}

export async function onshapeEnvironment(
  env: ServiceEnvironment,
  readParameter: (name: string) => Promise<string>,
): Promise<ServiceEnvironment> {
  if (!env.ONSHAPE_PARAMETER) return env;
  const parsed: unknown = JSON.parse(await readParameter(env.ONSHAPE_PARAMETER));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid Onshape server configuration.");
  }
  const allowed = new Set([
    "ONSHAPE_ACCESS_KEY",
    "ONSHAPE_SECRET_KEY",
    "ONSHAPE_SOURCE_URLS",
    "ONSHAPE_BASE_URL",
  ]);
  for (const [key, value] of Object.entries(parsed)) {
    if (!allowed.has(key) || typeof value !== "string") {
      throw new Error("Invalid Onshape server configuration.");
    }
  }
  const normalized = parsed as Partial<ServiceEnvironment>;
  if (typeof normalized.ONSHAPE_ACCESS_KEY === "string") {
    normalized.ONSHAPE_ACCESS_KEY = normalized.ONSHAPE_ACCESS_KEY.trim();
  }
  if (typeof normalized.ONSHAPE_SECRET_KEY === "string") {
    normalized.ONSHAPE_SECRET_KEY = normalized.ONSHAPE_SECRET_KEY.trim();
  }
  if (typeof normalized.ONSHAPE_BASE_URL === "string") {
    normalized.ONSHAPE_BASE_URL = normalized.ONSHAPE_BASE_URL.trim();
  }
  if (typeof normalized.ONSHAPE_SOURCE_URLS === "string") {
    normalized.ONSHAPE_SOURCE_URLS = normalized.ONSHAPE_SOURCE_URLS.trim();
  }
  return { ...env, ...normalized };
}
