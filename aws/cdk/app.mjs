import * as cdk from 'aws-cdk-lib';
import {createManufacturingStacks} from './stack.mjs';
const stage=process.env.AWS_DEPLOYMENT_STAGE||'preview';
const app=new cdk.App({outdir:process.env.CDK_OUTDIR||'cdk.out'});
createManufacturingStacks(app,{stage,puncherTableArn:process.env.PUNCHER_TABLE_ARN,account:process.env.CDK_DEFAULT_ACCOUNT||process.env.AWS_ACCOUNT_ID,region:process.env.CDK_DEFAULT_REGION||'us-east-2',hostedZoneId:process.env.AWS_HOSTED_ZONE_ID,googleClientId:process.env.GOOGLE_CLIENT_ID,adminEmails:String(process.env.ADMIN_EMAILS||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean)});
app.synth();
