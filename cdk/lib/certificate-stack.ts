import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import type { AppConfig } from "./config.js";

export class CertificateStack extends cdk.Stack {
  readonly certificate: acm.ICertificate;

  constructor(
    scope: Construct,
    id: string,
    props: cdk.StackProps & { config: AppConfig },
  ) {
    super(scope, id, props);
    const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", {
      hostedZoneId: props.config.hostedZoneId,
      zoneName: props.config.rootDomain,
    });
    this.certificate = new acm.Certificate(this, "Certificate", {
      domainName: props.config.subdomain,
      validation: acm.CertificateValidation.fromDns(zone),
    });
  }
}
