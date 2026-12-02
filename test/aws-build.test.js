import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,readdir} from 'node:fs/promises';
import {App} from 'aws-cdk-lib';
import {Template} from 'aws-cdk-lib/assertions';
import {createManufacturingStacks,validateAwsConfig} from '../aws/cdk/stack.mjs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {awsFetch} from '../aws/browser-transport.js';
import {lambdaRequest,lambdaResponse} from '../aws/lambda.js';

const config={stage:'preview',account:'111111111111',region:'us-east-2',hostedZoneId:'ZTESTZONE',googleClientId:'test.apps.googleusercontent.com',adminEmails:['admin@example.test']};
// OneDrive can lock staged CDK asset directories while they are being renamed.
const synthesisDirectory=()=>mkdtempSync(path.join(tmpdir(),'battlestation-cdk-'));
test('AWS build publishes only browser assets and a separate self-contained Lambda bundle',async()=>{
 execFileSync(process.execPath,['scripts/build-aws.mjs'],{stdio:'pipe'});
 const files=await readdir('aws-public');assert.ok(files.includes('app-shell.html'));assert.ok(!files.includes('server'));assert.ok(!files.some(f=>/secret|\.env|sqlite|lambda/.test(f)));
 const html=await readFile('aws-public/index.html','utf8');assert.match(html,/src="hosting-auth.js"/);assert.doesNotMatch(html,/src="app.js"/);assert.doesNotMatch(await readFile('aws-public/app-shell.html','utf8'),/<script/);
 const auth=await readFile('aws-public/hosting-auth.js','utf8');assert.match(auth,/api\/auth\/start/);assert.doesNotMatch(auth,/@netlify|localStorage\.setItem\(.+token|GOOGLE_CLIENT_SECRET|test@stmarobotics/);
 const bundled=await import('../aws-build/lambda/index.mjs');assert.equal(typeof bundled.handler,'function');
});
test('AWS templates retain isolated data and sessions, keep S3 private, forward cookies and disable API caching',()=>{
 const app=new App({outdir:synthesisDirectory()}),{stack,certificateStack}=createManufacturingStacks(app,config);app.synth();
 const template=Template.fromStack(stack),data=template.toJSON();
 template.resourceCountIs('AWS::DynamoDB::Table',2);template.resourceCountIs('AWS::S3::Bucket',2);
 for(const r of Object.values(data.Resources).filter(r=>['AWS::DynamoDB::Table','AWS::S3::Bucket'].includes(r.Type)))assert.equal(r.DeletionPolicy,'Retain');
 for(const r of Object.values(data.Resources).filter(r=>r.Type==='AWS::S3::Bucket'))assert.deepEqual(r.Properties.PublicAccessBlockConfiguration,{BlockPublicAcls:true,BlockPublicPolicy:true,IgnorePublicAcls:true,RestrictPublicBuckets:true});
 const distribution=Object.values(data.Resources).find(r=>r.Type==='AWS::CloudFront::Distribution').Properties.DistributionConfig;assert.deepEqual(distribution.Aliases,['manufacturing-preview.7028robotics.com']);
 const behavior=distribution.CacheBehaviors.find(b=>b.PathPattern==='/api/*');assert.equal(behavior.CachePolicyId,'4135ea2d-6df8-44a3-9df3-4b5a84be39ad');assert.equal(behavior.OriginRequestPolicyId,'b689b0a8-53d0-40ab-baf2-68738e2966ac');
 const api=Object.values(data.Resources).find(r=>r.Type==='AWS::Lambda::Function'&&r.Properties.Handler==='index.handler');assert.equal(api.Properties.Runtime,'nodejs24.x');assert.equal(api.Properties.Environment.Variables.DEPLOYMENT_STAGE,'preview');assert.equal(api.Properties.Environment.Variables.ALLOWED_ORIGIN,'https://manufacturing-preview.7028robotics.com');assert.equal(api.Properties.Environment.Variables.GOOGLE_CLIENT_SECRET_PARAMETER,'/7028-manufacturing/preview/google-client-secret');assert.equal(api.Properties.Environment.Variables.ONSHAPE_SECRET_KEY,undefined);
 assert.equal(certificateStack.region,'us-east-1');assert.equal(validateAwsConfig({...config,stage:'production'}).hostname,'manufacturing.7028robotics.com');assert.throws(()=>validateAwsConfig({...config,hostname:'manufacturing.7028robotics.com'}));
});
test('large workspace transfers round-trip through binary API Gateway events with bounded decompression',async()=>{
 let sent;const text=JSON.stringify({workspace:{notes:'abc'.repeat(1800000)}});
 const fetcher=awsFetch(async(input,options)=>{sent=options;return Response.json({ok:true});},'https://app.test');await fetcher('/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:text});
 assert.equal(sent.headers.get('Content-Encoding'),'gzip');assert.equal(sent.headers.get('Content-Type'),'application/octet-stream');assert.equal(gunzipSync(Buffer.from(sent.body)).toString(),text);
 const request=lambdaRequest({rawPath:'/api/workspace',headers:Object.fromEntries(sent.headers),body:Buffer.from(sent.body).toString('base64'),isBase64Encoded:true,requestContext:{http:{method:'PUT'}}},{ALLOWED_ORIGIN:'https://app.test'});assert.equal(await request.text(),text);assert.equal(request.headers.get('Content-Encoding'),null);
 const response=await lambdaResponse(Response.json({text}),'gzip, br');assert.equal(response.isBase64Encoded,true);assert.equal(response.headers['content-encoding'],'gzip');assert.equal(JSON.parse(gunzipSync(Buffer.from(response.body,'base64')).toString()).text,text);
 const bomb=gzipSync('x'.repeat(8000001)).toString('base64');assert.throws(()=>lambdaRequest({rawPath:'/api/workspace',headers:{'Content-Encoding':'gzip'},body:bomb,isBase64Encoded:true,requestContext:{http:{method:'PUT'}}},{ALLOWED_ORIGIN:'https://app.test'}),e=>e.status===413);
});

test('production synthesis uses its own hostname, storage prefix and secret paths',()=>{
 const app=new App({outdir:synthesisDirectory()}),{stack}=createManufacturingStacks(app,{...config,stage:'production'});app.synth();
 const data=Template.fromStack(stack).toJSON();
 const fn=Object.values(data.Resources).find(r=>r.Type==='AWS::Lambda::Function'&&r.Properties.Handler==='index.handler');
 assert.equal(fn.Properties.Environment.Variables.ALLOWED_ORIGIN,'https://manufacturing.7028robotics.com');
 assert.equal(fn.Properties.Environment.Variables.GOOGLE_CLIENT_SECRET_PARAMETER,'/7028-manufacturing/production/google-client-secret');
 assert.equal(fn.Properties.Environment.Variables.ONSHAPE_PARAMETER,'/7028-manufacturing/production/onshape');
 assert.match(JSON.stringify(data),/manufacturing\/production\/\*/);
 assert.doesNotMatch(JSON.stringify(data),/manufacturing-preview|\/7028-manufacturing\/preview\//);
});

test('optional Puncher connection grants only scoped reads on the existing source and no new source resources',()=>{
 const arn='arn:aws:dynamodb:us-east-2:111111111111:table/puncher-test',app=new App({outdir:synthesisDirectory()}),{stack}=createManufacturingStacks(app,{...config,puncherTableArn:arn});app.synth();const template=Template.fromStack(stack),data=template.toJSON();template.resourceCountIs('AWS::DynamoDB::Table',2);
 const statements=Object.values(data.Resources).filter(r=>r.Type==='AWS::IAM::Policy').flatMap(r=>r.Properties.PolicyDocument.Statement).filter(s=>JSON.stringify(s.Resource).includes('puncher-test'));
 assert.equal(statements.length,2);for(const s of statements){assert.ok([s.Action].flat().every(a=>['dynamodb:GetItem','dynamodb:Query'].includes(a)));assert.ok(s.Condition);assert.ok([arn,arn+'/index/GSI1'].includes(s.Resource));}
 const fn=Object.values(data.Resources).find(r=>r.Type==='AWS::Lambda::Function'&&r.Properties.Handler==='index.handler');assert.equal(fn.Properties.Environment.Variables.PUNCHER_TABLE_ARN,arn);assert.throws(()=>validateAwsConfig({...config,puncherTableArn:arn+'/*'}),/exact/);
});
