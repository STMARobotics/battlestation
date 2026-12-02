import type { App } from "aws-cdk-lib";

export interface AppConfig {
  appName: "frc7028-manufacturing";
  criticality: "low";
  googleClientId: string;
  allowedWorkspace: "stmarobotics.org";
  initialAdminEmails: string[];
  applicationRegion: "us-east-2";
  certificateRegion: "us-east-1";
  rootDomain: "7028robotics.com";
  hostedZoneId: string;
  deploymentStage: "preview" | "production";
  subdomain: string;
}

function required(app: App, name: string): string {
  const value = app.node.tryGetContext(name);
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Set the CDK context value "${name}".`);
  }
  return value.trim();
}

export function loadConfig(app: App): AppConfig {
  const stage = required(app, "deploymentStage");
  if (stage !== "preview" && stage !== "production") {
    throw new Error('deploymentStage must be "preview" or "production".');
  }
  if (
    required(app, "applicationRegion") !== "us-east-2" ||
    required(app, "certificateRegion") !== "us-east-1"
  ) {
    throw new Error(
      "BattleStation requires us-east-2 application stacks and us-east-1 certificates.",
    );
  }
  const initialAdminEmails = app.node.tryGetContext("initialAdminEmails");
  if (
    !Array.isArray(initialAdminEmails) ||
    initialAdminEmails.some(
      (email) =>
        typeof email !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()),
    )
  ) {
    throw new Error("initialAdminEmails must be an array of valid email addresses.");
  }
  const rootDomain = required(app, "rootDomain");
  const subdomain = required(
    app,
    stage === "production" ? "productionSubdomain" : "previewSubdomain",
  );
  if (subdomain === rootDomain || !subdomain.endsWith(`.${rootDomain}`)) {
    throw new Error("The stage hostname must be below rootDomain.");
  }
  const googleClientId = required(app, "googleClientId");
  if (!googleClientId.endsWith(".apps.googleusercontent.com")) {
    throw new Error("googleClientId must be a Google Web client ID.");
  }
  const hostedZoneId =
    process.env.AWS_HOSTED_ZONE_ID ??
    (typeof app.node.tryGetContext("hostedZoneId") === "string"
      ? String(app.node.tryGetContext("hostedZoneId")).trim()
      : "Z0000000000000");
  return {
    appName: "frc7028-manufacturing",
    criticality: "low",
    googleClientId,
    allowedWorkspace: "stmarobotics.org",
    initialAdminEmails: initialAdminEmails.map((email) => email.trim().toLowerCase()),
    applicationRegion: "us-east-2",
    certificateRegion: "us-east-1",
    rootDomain: "7028robotics.com",
    hostedZoneId,
    deploymentStage: stage,
    subdomain,
  };
}
