import * as cdk from 'aws-cdk-lib';
import {createManufacturingStacks} from './stack.mjs';
import {deploymentConfig} from '../deployment-config.js';
const app=new cdk.App({outdir:process.env.CDK_OUTDIR||'cdk.out'});
createManufacturingStacks(app,deploymentConfig(process.env));
app.synth();
