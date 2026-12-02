import { gzipSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { lambdaResponse, requestFromEvent } from "../src/lambda.js";
import type { APIGatewayProxyEventV2 } from "aws-lambda";

const event = (
  patch: Partial<APIGatewayProxyEventV2> = {},
): APIGatewayProxyEventV2 =>
  ({
    rawPath: "/api/workspace",
    rawQueryString: "",
    headers: {},
    requestContext: { http: { method: "GET" } },
    ...patch,
  }) as APIGatewayProxyEventV2;

describe("Lambda HTTP conversion", () => {
  it("uses the configured origin, preserves cookies, and strips spoofed identity", () => {
    const request = requestFromEvent(
      event({
        headers: {
          host: "evil.example",
          "oai-authenticated-user-email": "forged@example.test",
        },
        cookies: ["one=1", "two=2"],
        rawQueryString: "source=app",
      }),
      "https://manufacturing-preview.7028robotics.com",
    );
    expect(request.url).toBe(
      "https://manufacturing-preview.7028robotics.com/api/workspace?source=app",
    );
    expect(request.headers.get("cookie")).toBe("one=1; two=2");
    expect(request.headers.get("oai-authenticated-user-email")).toBeNull();
    expect(request.headers.get("host")).toBeNull();
  });

  it("bounds compressed requests and compresses large responses", async () => {
    const text = JSON.stringify({ workspace: "x".repeat(200_000) });
    const request = requestFromEvent(
      event({
        headers: { "content-encoding": "gzip" },
        body: gzipSync(text).toString("base64"),
        isBase64Encoded: true,
        requestContext: {
          http: { method: "PUT" },
        } as APIGatewayProxyEventV2["requestContext"],
      }),
      "https://app.example.test",
    );
    expect(await request.text()).toBe(text);
    expect(request.headers.get("content-encoding")).toBeNull();
    const response = await lambdaResponse(Response.json(JSON.parse(text)), "gzip");
    if (typeof response === "string") throw new Error("Expected a structured response.");
    expect(response.isBase64Encoded).toBe(true);
    expect(
      JSON.parse(gunzipSync(Buffer.from(String(response.body), "base64")).toString()),
    ).toEqual(JSON.parse(text));
    expect(() =>
      requestFromEvent(
        event({
          body: "x".repeat(4_500_001),
          requestContext: {
            http: { method: "PUT" },
          } as APIGatewayProxyEventV2["requestContext"],
        }),
        "https://app.example.test",
      ),
    ).toThrow(/large/);
  });
});
