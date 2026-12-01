import {createPuncherReader} from './puncher.js';
import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {S3Client} from '@aws-sdk/client-s3';
import {SSMClient} from '@aws-sdk/client-ssm';
import {awsWorkspaceDatabase} from './workspace-database.js';
import {awsAuthStore} from './auth-store.js';
import {googleAuthentication} from './google-auth.js';
import {parameterReader,onshapeEnvironment} from './secrets.js';
import {readOnshapeParts} from '../worker/onshape-api.js';
import {createHostedApi} from '../server/hosted-api.js';
import {gunzipSync,gzipSync} from 'node:zlib';

export function lambdaRequest(event,env){
 const origin=new URL(env.ALLOWED_ORIGIN);
 if(origin.protocol!=='https:'||origin.origin!==env.ALLOWED_ORIGIN)throw Error('Invalid public origin.');
 if(!/^\/api\//.test(event.rawPath||'')||event.rawPath.includes('\\'))throw Error('Invalid API route.');
 const target=new URL(origin.origin);target.pathname=event.rawPath;target.search=event.rawQueryString||'';
 const headers=new Headers(event.headers||{});headers.delete('host');
 for(const key of [...headers.keys()])if(key.startsWith('oai-authenticated-'))headers.delete(key);
 // HTTP API v2 moves Cookie headers to event.cookies.
 if(event.cookies?.length)headers.set('Cookie',event.cookies.join('; '));
 const method=event.requestContext?.http?.method||'GET';
 let body=event.isBase64Encoded?Buffer.from(event.body||'','base64'):Buffer.from(event.body||'');
 if(body.length>4_500_000)throw Object.assign(Error('Save is too large for the AWS API.'),{status:413});
 if(headers.get('Content-Encoding')==='gzip'){
  try{body=gunzipSync(body,{maxOutputLength:8_000_000});}catch{throw Object.assign(Error('Invalid or oversized compressed save.'),{status:413});}
  headers.delete('Content-Encoding');headers.delete('Content-Length');headers.set('Content-Type','application/json');
 }else if(headers.has('Content-Encoding'))throw Object.assign(Error('Unsupported save encoding.'),{status:415});
 return new Request(target,{method,headers,...(!['GET','HEAD'].includes(method)?{body}:{})});
}
export async function lambdaResponse(response,acceptEncoding=''){
 const cookies=response.headers.getSetCookie();
 const headers=Object.fromEntries([...response.headers].filter(([key])=>key!=='set-cookie'));
 headers['cache-control']='private, no-store';headers['x-content-type-options']='nosniff';
 const body=await response.text();
 const acceptsGzip=acceptEncoding.split(',').some(item=>{const [name,...parameters]=item.trim().split(';'),quality=parameters.find(p=>p.trim().startsWith('q='));return name.toLowerCase()==='gzip'&&(!quality||Number(quality.trim().slice(2))>0);});
 if(Buffer.byteLength(body)>131072&&acceptsGzip){
  const packed=gzipSync(body);if(packed.length>4_500_000)return lambdaResponse(Response.json({error:'The response exceeds the AWS transfer limit. Ask an admin to archive older project history.'},{status:413}));
  headers['content-encoding']='gzip';delete headers['content-length'];headers.vary='Cookie, Accept-Encoding';
  return {statusCode:response.status,headers,...(cookies.length?{cookies}:{}),body:packed.toString('base64'),isBase64Encoded:true};
 }
 if(Buffer.byteLength(body)>4_500_000)return lambdaResponse(Response.json({error:'A compressed connection is required for this workspace. Use a current browser.'},{status:413}));
 return {statusCode:response.status,headers,...(cookies.length?{cookies}:{}),body,isBase64Encoded:false};
}
export function createAwsHandler({env,dynamo,s3,ssm,auth,readBom=(settings,fetcher,options)=>readOnshapeParts(settings,fetcher,{...options,timeoutMs:22000}),readVendor,readCatalog,attendance}){
 if(!['preview','production'].includes(env.DEPLOYMENT_STAGE))throw Error('Choose an explicit AWS deployment stage.');
 const readParameter=parameterReader(ssm);
 const authentication=auth||googleAuthentication({env,store:awsAuthStore(dynamo,env.AUTH_TABLE),readParameter});
 return async event=>{
  try{
   const request=lambdaRequest(event,env);let authResponse=await authentication.handle(request);
   if(authResponse){
    if(authResponse.status>=400&&['/api/auth/start','/api/auth/callback'].includes(new URL(request.url).pathname)){
     const headers=new Headers(authResponse.headers);headers.set('Content-Type','text/html; charset=utf-8');
     authResponse=new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google sign-in · BattleStation</title><link rel="stylesheet" href="/styles.css"><body><main class="auth-screen"><section class="auth-card"><span class="team-number">7028</span><h1>Sign-in did not finish</h1><p>Use your approved team Google account. If this keeps happening, ask an admin to check the Google sign-in setup.</p><a class="primary" href="/">Return to the board</a></section></main></body></html>',{status:authResponse.status,headers});
    }
    return lambdaResponse(authResponse);
   }
   const database=awsWorkspaceDatabase({dynamo,s3,table:env.WORKSPACE_TABLE,bucket:env.WORKSPACE_BUCKET,namespace:'manufacturing:'+env.DEPLOYMENT_STAGE});
   const api=createHostedApi({getEnv:()=>env,getWorkspaceDatabase:()=>database,getOnshapeEnv:e=>onshapeEnvironment(e,readParameter),readBom,readVendor,readCatalog,getAttendance:()=>attendance||(env.PUNCHER_TABLE_ARN?createPuncherReader({tableArn:env.PUNCHER_TABLE_ARN}):null),getUser:async()=>{
    const identity=await authentication.user(request);if(!identity)return null;
    // Role grants are evaluated against current configuration/roster on every request.
    const row=await database.prepare('SELECT state_json, revision FROM workspace_state WHERE id = ?').bind('team').first();
    const students=row?JSON.parse(row.state_json).students||[]:[];
    const linked=students.some(s=>s.active&&s.email?.trim().toLowerCase()===identity.email.toLowerCase());
    return {...identity,roles:linked?['member']:[]};
   }});
   return lambdaResponse(await api(request),request.headers.get('Accept-Encoding')||'');
  }catch(error){return lambdaResponse(Response.json({error:error.status===413?'This save is too large. Keep a backup and ask an admin to archive older project history.':error.status===415?'Unsupported save encoding. Refresh the app.':'The AWS service is unavailable. Retry shortly.'},{status:[413,415].includes(error.status)?error.status:503}));}
 };
}
let liveHandler;
export async function handler(event){
 liveHandler??=createAwsHandler({env:process.env,dynamo:new DynamoDBClient({}),s3:new S3Client({}),ssm:new SSMClient({})});
 return liveHandler(event);
}
