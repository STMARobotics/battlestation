import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { BackendStack } from "../lib/backend-stack.js";
import { CertificateStack } from "../lib/certificate-stack.js";
import { FrontendStack } from "../lib/frontend-stack.js";
import type { AppConfig } from "../lib/config.js";

const config: AppConfig = {
  appName: "frc7028-manufacturing",
  criticality: "low",
  googleClientId: "test.apps.googleusercontent.com",
  allowedWorkspace: "stmarobotics.org",
  initialAdminEmails: ["admin@stmarobotics.org"],
  applicationRegion: "us-east-2",
  certificateRegion: "us-east-1",
  rootDomain: "7028robotics.com",
  hostedZoneId: "ZTESTZONE",
  deploymentStage: "production",
  subdomain: "battlestation.7028robotics.com",
};
const fixture = resolve(import.meta.dirname, "fixture-lambda");
const siteFixture = resolve(import.meta.dirname, "fixture-site");

beforeAll(() => {
  mkdirSync(fixture, { recursive: true });
  writeFileSync(resolve(fixture, "index.mjs"), "export const handler=()=>({statusCode:200})");
  mkdirSync(siteFixture, { recursive: true });
  writeFileSync(resolve(siteFixture, "index.html"), "<!doctype html><title>test</title>");
});

function synth() {
  const app = new cdk.App();
  return Template.fromStack(
    new BackendStack(app, "Backend", {
      config,
      env: { account: "738044534240", region: "us-east-2" },
      lambdaAssetPath: fixture,
    }),
  );
}

describe("BattleStation infrastructure", () => {
  it("creates exactly one on-demand, retained application table without PITR", () => {
    const template = synth();
    template.resourceCountIs("AWS::DynamoDB::Table", 1);
    template.hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
      PointInTimeRecoverySpecification: Match.absent(),
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
      TimeToLiveSpecification: { AttributeName: "ttl", Enabled: true },
    });
    expect(template.findResources("AWS::S3::Bucket")).toEqual({});
    expect(template.findResources("AWS::Backup::BackupPlan")).toEqual({});
    expect(template.findResources("AWS::SecretsManager::Secret")).toEqual({});
  });

  it("uses one ARM64 Lambda and a throttled uncached API", () => {
    const template = synth();
    template.resourceCountIs("AWS::Lambda::Function", 1);
    template.hasResourceProperties("AWS::Lambda::Function", {
      Architectures: ["arm64"],
      Runtime: "nodejs24.x",
      MemorySize: 256,
      Timeout: 15,
      Environment: {
        Variables: Match.objectLike({
          DEPLOYMENT_STAGE: "production",
          TABLE_NAME: Match.anyValue(),
          GOOGLE_CLIENT_SECRET_PARAMETER:
            "/frc7028-manufacturing/production/google-client-secret",
        }),
      },
    });
    template.hasResourceProperties("AWS::ApiGatewayV2::Stage", {
      DefaultRouteSettings: {
        DetailedMetricsEnabled: false,
        ThrottlingBurstLimit: 40,
        ThrottlingRateLimit: 20,
      },
    });
  });

  it("contains no legacy snapshot, attendance table, or managed admin permission", () => {
    const template = synth().toJSON();
    const text = JSON.stringify(template);
    expect(text).not.toMatch(
      /AWS::SecretsManager|AWS::RDS|AWS::ElastiCache|AWS::ECS|AdministratorAccess/i,
    );
    expect(text).not.toContain("WORKSPACE_BUCKET");
    expect(text).not.toContain("AUTH_TABLE");
  });

  it("keeps frontend assets private, proxies uncached API paths, and uses a us-east-1 certificate", () => {
    const app = new cdk.App();
    const backend = new BackendStack(app, "Backend", {
      config,
      env: { account: "738044534240", region: "us-east-2" },
      lambdaAssetPath: fixture,
    });
    const certificate = new CertificateStack(app, "Certificate", {
      config,
      env: { account: "738044534240", region: "us-east-1" },
    });
    const frontend = new FrontendStack(app, "Frontend", {
      config,
      backend,
      certificate: certificate.certificate,
      siteAssetPath: siteFixture,
      env: { account: "738044534240", region: "us-east-2" },
    });
    const template = Template.fromStack(frontend).toJSON();
    const bucket = Object.values(template.Resources).find(
      (resource: any) => resource.Type === "AWS::S3::Bucket",
    ) as any;
    expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    });
    const distribution = Object.values(template.Resources).find(
      (resource: any) => resource.Type === "AWS::CloudFront::Distribution",
    ) as any;
    expect(
      distribution.Properties.DistributionConfig.CacheBehaviors.map(
        (behavior: any) => behavior.PathPattern,
      ),
    ).toEqual(expect.arrayContaining(["/api", "/api/*"]));
    expect(
      distribution.Properties.DistributionConfig.CacheBehaviors.every(
        (behavior: any) =>
          behavior.CachePolicyId === "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
      ),
    ).toBe(true);
    expect(certificate.region).toBe("us-east-1");
  });
});
