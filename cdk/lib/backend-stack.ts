import * as apigatewayv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as iam from "aws-cdk-lib/aws-iam";
import * as ssm from "aws-cdk-lib/aws-ssm";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import { resolve } from "node:path";
import type { AppConfig } from "./config.js";

export interface BackendStackProps extends cdk.StackProps {
  config: AppConfig;
  lambdaAssetPath?: string;
}

export class BackendStack extends cdk.Stack {
  readonly api: apigatewayv2.HttpApi;
  readonly table: dynamodb.Table;

  constructor(scope: Construct, id: string, props: BackendStackProps) {
    super(scope, id, props);
    const { config } = props;
    this.table = new dynamodb.Table(this, "ApplicationTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      timeToLiveAttribute: "ttl",
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const logGroup = new logs.LogGroup(this, "ApiLogs", {
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    const secretRoot = `/${config.appName}/${config.deploymentStage}`;
    const apiFunction = new lambda.Function(this, "ApiFunction", {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(60),
      handler: "index.handler",
      code: lambda.Code.fromAsset(
        props.lambdaAssetPath ?? resolve(import.meta.dirname, "../.build/lambda"),
      ),
      logGroup,
      environment: {
        TABLE_NAME: this.table.tableName,
        DEPLOYMENT_STAGE: config.deploymentStage,
        ALLOWED_ORIGIN: `https://${config.subdomain}`,
        ALLOWED_DOMAIN: config.allowedWorkspace,
        ADMIN_EMAILS: config.initialAdminEmails.join(","),
        GOOGLE_CLIENT_ID: config.googleClientId,
        GOOGLE_CLIENT_SECRET_PARAMETER: `${secretRoot}/google-client-secret`,
        ONSHAPE_PARAMETER: `${secretRoot}/onshape`,
      },
    });
    apiFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "dynamodb:GetItem",
          "dynamodb:Query",
          "dynamodb:PutItem",
          "dynamodb:UpdateItem",
          "dynamodb:DeleteItem",
        ],
        resources: [this.table.tableArn],
      }),
    );
    const parameterArns = [
      `${secretRoot}/google-client-secret`,
      `${secretRoot}/onshape`,
    ].map((name) =>
      cdk.Stack.of(this).formatArn({
        service: "ssm",
        resource: "parameter",
        resourceName: name.slice(1),
      }),
    );
    apiFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["ssm:GetParameter"],
        resources: parameterArns,
      }),
    );
    apiFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["kms:Decrypt"],
        resources: ["*"],
        conditions: {
          StringEquals: {
            "kms:ViaService": `ssm.${config.applicationRegion}.amazonaws.com`,
            "kms:EncryptionContext:PARAMETER_ARN": parameterArns,
          },
        },
      }),
    );
    this.api = new apigatewayv2.HttpApi(this, "HttpApi", {
      createDefaultStage: true,
      disableExecuteApiEndpoint: false,
    });
    const integration = new integrations.HttpLambdaIntegration(
      "ApiIntegration",
      apiFunction,
    );
    this.api.addRoutes({
      path: "/api",
      methods: [apigatewayv2.HttpMethod.ANY],
      integration,
    });
    this.api.addRoutes({
      path: "/api/{proxy+}",
      methods: [apigatewayv2.HttpMethod.ANY],
      integration,
    });
    const stage = this.api.defaultStage?.node
      .defaultChild as apigatewayv2.CfnStage;
    stage.defaultRouteSettings = {
      throttlingRateLimit: 20,
      throttlingBurstLimit: 40,
      detailedMetricsEnabled: false,
    };
    new cdk.CfnOutput(this, "ApiEndpoint", { value: this.api.apiEndpoint });
    new cdk.CfnOutput(this, "TableName", { value: this.table.tableName });
  }
}
