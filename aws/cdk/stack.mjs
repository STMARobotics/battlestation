import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import {HttpLambdaIntegration} from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as deployment from 'aws-cdk-lib/aws-s3-deployment';
import path from 'node:path';
import {puncherTable} from '../puncher.js';

export function validateAwsConfig(config){
 if(!['preview','production'].includes(config.stage)||!/^\d{12}$/.test(config.account||'')||!/^us-[a-z]+-\d$/.test(config.region||'')||!/^Z[A-Z0-9]+$/.test(config.hostedZoneId||'')||!config.googleClientId?.endsWith('.apps.googleusercontent.com'))throw Error('Set an AWS account, region, stage, hosted zone and dedicated Google Web client ID.');
 const hostname=config.stage==='production'?'manufacturing.7028robotics.com':'manufacturing-preview.7028robotics.com';
 if(config.hostname&&config.hostname!==hostname)throw Error('The hostname must match the deployment stage.');
 const adminEmails=config.adminEmails||[];
 if(config.puncherTableArn)puncherTable(config.puncherTableArn);
 if(!Array.isArray(adminEmails)||!adminEmails.length||adminEmails.some(email=>!/^\S+@\S+\.\S+$/.test(email)))throw Error('Configure the approved administrator emails before deployment.');
 return {...config,hostname,adminEmails,allowedDomain:'stmarobotics.org'};
}
export function createManufacturingStacks(app,input){
 const config=validateAwsConfig(input),name='frc7028-manufacturing-'+config.stage;
 cdk.Tags.of(app).add('Application','7028-Manufacturing');cdk.Tags.of(app).add('Stage',config.stage);
 const certificateStack=new cdk.Stack(app,name+'-certificate',{env:{account:config.account,region:'us-east-1'},crossRegionReferences:true});
 const zone=route53.HostedZone.fromHostedZoneAttributes(certificateStack,'Zone',{hostedZoneId:config.hostedZoneId,zoneName:'7028robotics.com'});
 const certificate=new acm.Certificate(certificateStack,'Certificate',{domainName:config.hostname,validation:acm.CertificateValidation.fromDns(zone)});
 const stack=new cdk.Stack(app,name,{env:{account:config.account,region:config.region},crossRegionReferences:true});
 const bucketProps={blockPublicAccess:s3.BlockPublicAccess.BLOCK_ALL,encryption:s3.BucketEncryption.S3_MANAGED,enforceSSL:true,removalPolicy:cdk.RemovalPolicy.RETAIN};
 const snapshots=new s3.Bucket(stack,'WorkspaceSnapshots',{...bucketProps,versioned:true});
 const website=new s3.Bucket(stack,'Website',bucketProps);
 const tableProps={partitionKey:{name:'id',type:dynamodb.AttributeType.STRING},billingMode:dynamodb.BillingMode.PAY_PER_REQUEST,removalPolicy:cdk.RemovalPolicy.RETAIN,pointInTimeRecoverySpecification:{pointInTimeRecoveryEnabled:true},encryption:dynamodb.TableEncryption.AWS_MANAGED};
 const workspace=new dynamodb.Table(stack,'WorkspacePointer',tableProps);
 const sessions=new dynamodb.Table(stack,'Sessions',{...tableProps,timeToLiveAttribute:'ttl'});
 const secretRoot='/7028-manufacturing/'+config.stage;
 const apiLog=new logs.LogGroup(stack,'ApiLogs',{retention:logs.RetentionDays.ONE_MONTH,removalPolicy:cdk.RemovalPolicy.RETAIN});
 const fn=new lambda.Function(stack,'Api',{runtime:lambda.Runtime.NODEJS_24_X,architecture:lambda.Architecture.ARM_64,handler:'index.handler',code:lambda.Code.fromAsset(path.resolve('aws-build/lambda')),memorySize:512,timeout:cdk.Duration.seconds(29),logGroup:apiLog,environment:{
  DEPLOYMENT_STAGE:config.stage,ALLOWED_ORIGIN:'https://'+config.hostname,ALLOWED_DOMAIN:config.allowedDomain,
  GOOGLE_CLIENT_ID:config.googleClientId,GOOGLE_CLIENT_SECRET_PARAMETER:secretRoot+'/google-client-secret',ONSHAPE_PARAMETER:secretRoot+'/onshape',
  ADMIN_EMAILS:config.adminEmails.join(','),WORKSPACE_TABLE:workspace.tableName,WORKSPACE_BUCKET:snapshots.bucketName,AUTH_TABLE:sessions.tableName,...(config.puncherTableArn?{PUNCHER_TABLE_ARN:config.puncherTableArn}:{})
 }});
 workspace.grant(fn,'dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem');
 sessions.grant(fn,'dynamodb:GetItem','dynamodb:PutItem','dynamodb:UpdateItem','dynamodb:DeleteItem');
 if(config.puncherTableArn){
  fn.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:GetItem','dynamodb:Query'],resources:[config.puncherTableArn],conditions:{'ForAllValues:StringLike':{'dynamodb:LeadingKeys':['APP#PUNCHER','ACTIVE','USER#*','ATTENDANCE#*']}}}));
  fn.addToRolePolicy(new iam.PolicyStatement({actions:['dynamodb:Query'],resources:[config.puncherTableArn+'/index/GSI1'],conditions:{'ForAllValues:StringEquals':{'dynamodb:LeadingKeys':['USERS']}}}));
 }
 const prefix='manufacturing/'+config.stage+'/*';snapshots.grantRead(fn,prefix);
 fn.addToRolePolicy(new iam.PolicyStatement({actions:['s3:PutObject'],resources:[snapshots.arnForObjects(prefix)]}));
 const parameterArns=['google-client-secret','onshape'].map(key=>stack.formatArn({service:'ssm',resource:'parameter',resourceName:secretRoot.slice(1)+'/'+key}));
 fn.addToRolePolicy(new iam.PolicyStatement({actions:['ssm:GetParameter'],resources:parameterArns}));
 fn.addToRolePolicy(new iam.PolicyStatement({actions:['kms:Decrypt'],resources:['*'],conditions:{StringEquals:{'kms:ViaService':'ssm.'+config.region+'.amazonaws.com','kms:EncryptionContext:PARAMETER_ARN':parameterArns}}}));
 const api=new apigw.HttpApi(stack,'HttpApi',{createDefaultStage:true});
 api.addRoutes({path:'/api/{proxy+}',methods:[apigw.HttpMethod.ANY],integration:new HttpLambdaIntegration('ApiIntegration',fn)});
 const stage=api.defaultStage.node.defaultChild;stage.defaultRouteSettings={throttlingBurstLimit:40,throttlingRateLimit:20};
 const apiDomain=cdk.Fn.select(2,cdk.Fn.split('/',api.apiEndpoint));
 const security=new cloudfront.ResponseHeadersPolicy(stack,'SecurityHeaders',{securityHeadersBehavior:{contentTypeOptions:{override:true},frameOptions:{frameOption:cloudfront.HeadersFrameOption.DENY,override:true},referrerPolicy:{referrerPolicy:cloudfront.HeadersReferrerPolicy.NO_REFERRER,override:true},strictTransportSecurity:{accessControlMaxAge:cdk.Duration.days(365),includeSubdomains:true,override:true},contentSecurityPolicy:{contentSecurityPolicy:"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",override:true}}});
 const distribution=new cloudfront.Distribution(stack,'Distribution',{domainNames:[config.hostname],certificate,defaultRootObject:'index.html',defaultBehavior:{origin:origins.S3BucketOrigin.withOriginAccessControl(website),viewerProtocolPolicy:cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,cachePolicy:cloudfront.CachePolicy.CACHING_DISABLED,responseHeadersPolicy:security},additionalBehaviors:{'/api/*':{origin:new origins.HttpOrigin(apiDomain),viewerProtocolPolicy:cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,allowedMethods:cloudfront.AllowedMethods.ALLOW_ALL,cachePolicy:cloudfront.CachePolicy.CACHING_DISABLED,originRequestPolicy:cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,responseHeadersPolicy:security}}});
 new deployment.BucketDeployment(stack,'BrowserAssets',{sources:[deployment.Source.asset(path.resolve('aws-public'))],destinationBucket:website,distribution,distributionPaths:['/*'],cacheControl:[deployment.CacheControl.noCache()],prune:false});
 const dnsZone=route53.HostedZone.fromHostedZoneAttributes(stack,'DnsZone',{hostedZoneId:config.hostedZoneId,zoneName:'7028robotics.com'});
 new route53.ARecord(stack,'WebsiteDns',{zone:dnsZone,recordName:config.hostname,target:route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution))});
 for(const [key,value] of Object.entries({AppUrl:'https://'+config.hostname,GoogleCallbackUrl:'https://'+config.hostname+'/api/auth/callback',WorkspaceBucket:snapshots.bucketName,WorkspaceTable:workspace.tableName,SessionTable:sessions.tableName,GoogleSecretParameter:secretRoot+'/google-client-secret',OnshapeParameter:secretRoot+'/onshape'}))new cdk.CfnOutput(stack,key,{value});
 return {stack,certificateStack};
}
