#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { BackendStack } from "../lib/backend-stack.js";
import { CertificateStack } from "../lib/certificate-stack.js";
import { loadConfig } from "../lib/config.js";
import { FrontendStack } from "../lib/frontend-stack.js";

const app = new cdk.App();
const config = loadConfig(app);
const account = process.env.CDK_DEFAULT_ACCOUNT ?? "738044534240";
const name = `${config.appName}-${config.deploymentStage}`;
const backend = new BackendStack(app, `${name}-backend`, {
  config,
  env: { account, region: config.applicationRegion },
  stackName: `${name}-backend`,
});
const certificate = new CertificateStack(app, `${name}-certificate`, {
  config,
  env: { account, region: config.certificateRegion },
  stackName: `${name}-certificate`,
  crossRegionReferences: true,
});
const frontend = new FrontendStack(app, `${name}-frontend`, {
  config,
  backend,
  certificate: certificate.certificate,
  env: { account, region: config.applicationRegion },
  stackName: `${name}-frontend`,
  crossRegionReferences: true,
});
frontend.addStackDependency(backend);
frontend.addStackDependency(certificate);
cdk.Tags.of(app).add("Application", config.appName);
cdk.Tags.of(app).add("Stage", config.deploymentStage);
