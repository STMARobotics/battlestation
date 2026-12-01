import test from 'node:test';
import assert from 'node:assert/strict';
import {awsWorkspaceDatabase} from '../aws/workspace-database.js';
import {awsAuthStore} from '../aws/auth-store.js';
import {googleAuthentication,verifyGoogleClaims} from '../aws/google-auth.js';
import {createAwsHandler,lambdaRequest,lambdaResponse} from '../aws/lambda.js';
import {parameterReader,onshapeEnvironment} from '../aws/secrets.js';
import {normalizeAssignments,makeDemo} from '../dist/model.js';
import {moveSnapshot} from '../dist/stage-requests.js';

const env={DEPLOYMENT_STAGE:'preview',ALLOWED_ORIGIN:'https://manufacturing-preview.7028robotics.com',ALLOWED_DOMAIN:'stmarobotics.org',GOOGLE_CLIENT_ID:'unit-test.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET_PARAMETER:'/7028-manufacturing/preview/google-client-secret',ONSHAPE_PARAMETER:'/7028-manufacturing/preview/onshape',ADMIN_EMAILS:'admin@stmarobotics.org,approved@gmail.com',WORKSPACE_TABLE:'workspace-test',WORKSPACE_BUCKET:'snapshots-test',AUTH_TABLE:'auth-test'};
function memory(){
 const rows=new Map(),objects=new Map(),commands=[];
 const fail=()=>{throw Object.assign(Error('Conditional write'),{name:'ConditionalCheckFailedException'});};
 const key=input=>input.TableName+':'+(input.Key||input.Item).id.S;
 const dynamo={async send(command){const i=command.input,type=command.constructor.name;commands.push({type,input:i});const id=key(i),old=rows.get(id);
  if(type==='GetItemCommand')return {Item:structuredClone(old)};
  if(type==='DeleteItemCommand'){rows.delete(id);return {};}
  if(type==='PutItemCommand'){if(old)fail();rows.set(id,structuredClone(i.Item));return {};}
  if(type==='UpdateItemCommand'){
   if(i.ConditionExpression==='revision = :expected'){if(!old||old.revision.N!==i.ExpressionAttributeValues[':expected'].N)fail();rows.set(id,{...old,revision:i.ExpressionAttributeValues[':next'],objectKey:i.ExpressionAttributeValues[':object'],sha256:i.ExpressionAttributeValues[':hash']});return {};}
   if(!old||Number(old.ttl.N)<=Number(i.ExpressionAttributeValues[':now'].N)||old.used)fail();rows.set(id,{...old,used:{BOOL:true}});return {Attributes:structuredClone(old)};
  }
  throw Error(type);
 }};
 const s3={async send(command){const i=command.input,id=i.Bucket+':'+i.Key;commands.push({type:command.constructor.name,input:i});if(command.constructor.name==='PutObjectCommand'){assert.equal(i.IfNoneMatch,'*');assert.ok(!objects.has(id));objects.set(id,String(i.Body));return {};}const body=objects.get(id);if(body===undefined)throw Error('Object missing');return {Body:{transformToString:async()=>body}};}};
 return {rows,objects,commands,dynamo,s3};
}
const database=(m,stage='preview')=>awsWorkspaceDatabase({...m,table:env.WORKSPACE_TABLE,bucket:env.WORKSPACE_BUCKET,namespace:'manufacturing:'+stage});
const read=db=>db.prepare('SELECT state_json, revision FROM workspace_state WHERE id = ?').bind('team').first();
const insert=(db,value)=>db.prepare('INSERT OR IGNORE INTO workspace_state (id,state_json,revision) VALUES (?,?,?)').bind('team',JSON.stringify(value),1).run();
const update=(db,value,revision)=>db.prepare('UPDATE workspace_state SET state_json = ?, revision = ? WHERE id = ? AND revision = ?').bind(JSON.stringify(value),revision+1,'team',revision).run();
test('AWS snapshots exceed the DynamoDB item limit, retain history, isolate stages and use atomic revision pointers',async()=>{
 const m=memory(),large={history:'x'.repeat(700000)};assert.equal((await insert(database(m),large)).meta.changes,1);assert.deepEqual(JSON.parse((await read(database(m))).state_json),large);
 assert.ok(JSON.stringify([...m.rows.values()][0]).length<1000);assert.equal(await read(database(m,'production')),null);
 const a=database(m),b=database(m);await Promise.all([read(a),read(b)]);assert.equal((await update(a,{history:'first'},1)).meta.changes,1);assert.equal((await update(b,{history:'second'},1)).meta.changes,0);
 assert.deepEqual(JSON.parse((await read(database(m))).state_json),{history:'first'});assert.equal(m.objects.size,3);assert.ok([...m.objects.values()].some(v=>v.includes('x'.repeat(1000))));
});
test('failed snapshot upload cannot advance the pointer and tampered/cross-stage snapshots fail closed',async()=>{
 const m=memory();await insert(database(m),{original:true});const broken=database({...m,s3:{send:async()=>{throw Error('Unavailable');}}});await assert.rejects(()=>update(broken,{bad:true},1));assert.equal((await read(database(m))).revision,1);
 const pointer=[...m.rows.values()][0];m.objects.set(env.WORKSPACE_BUCKET+':'+pointer.objectKey.S,'tampered');await assert.rejects(()=>read(database(m)),/integrity/);
 pointer.objectKey.S='manufacturing/production/private.json';await assert.rejects(()=>read(database(m)),/pointer/);
});
function authFixture(){
 const m=memory();let now=Date.now(),payload,exchange;
 const auth=googleAuthentication({env,store:awsAuthStore(m.dynamo,env.AUTH_TABLE),readParameter:async()=> 'server-only-secret',now:()=>now,fetcher:async(url,options)=>{exchange={url,options};return Response.json({id_token:'verified-test-token'});},verifier:{async verifyIdToken(options){assert.equal(options.audience,env.GOOGLE_CLIENT_ID);assert.equal(options.idToken,'verified-test-token');return {getPayload:()=>payload};}}});
 return {...m,auth,setNow:n=>now=n,setPayload:p=>payload=p,getExchange:()=>exchange};
}
async function begin(f){const r=await f.auth.handle(new Request(env.ALLOWED_ORIGIN+'/api/auth/start?admin=1&returnTo=https://evil.test'));const url=new URL(r.headers.get('Location')),state=url.searchParams.get('state');const pending=[...f.rows.values()].find(r=>r.id.S.startsWith('oauth:'));return {url,state,nonce:JSON.parse(pending.data.S).nonce,cookie:r.headers.getSetCookie()[0].split(';')[0]};}
const claims=nonce=>({sub:'stable-google-subject',email:'student@stmarobotics.org',email_verified:true,hd:env.ALLOWED_DOMAIN,iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,exp:Date.now()/1000+3600,nonce,name:'Student'});
test('Google code flow binds browser state, PKCE and nonce; stores only an opaque cookie and revokes logout',async()=>{
 const f=authFixture(),start=await begin(f);assert.equal(start.url.origin,'https://accounts.google.com');assert.equal(start.url.searchParams.get('code_challenge_method'),'S256');assert.equal(start.url.searchParams.get('redirect_uri'),env.ALLOWED_ORIGIN+'/api/auth/callback');
 f.setPayload(claims(start.nonce));const callback=new Request(env.ALLOWED_ORIGIN+'/api/auth/callback?'+new URLSearchParams({state:start.state,code:'one-use-code'}),{headers:{Cookie:start.cookie}});const r=await f.auth.handle(callback);assert.equal(r.status,303);assert.equal(r.headers.get('Location'),'/?admin=1');const cookie=r.headers.getSetCookie().find(c=>c.startsWith('__Host-7028-manufacturing-preview-session='));assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);assert.doesNotMatch(cookie,/verified-test-token|google-subject|student@/);
 const exchange=f.getExchange();assert.equal(exchange.url,'https://oauth2.googleapis.com/token');assert.ok(exchange.options.body.get('code_verifier'));assert.equal(exchange.options.body.get('client_secret'),'server-only-secret');
 const request=new Request(env.ALLOWED_ORIGIN+'/api/session',{headers:{Cookie:cookie.split(';')[0]}});assert.equal((await f.auth.user(request)).id,'google:stable-google-subject');assert.equal((await f.auth.handle(callback)).status,401);
 assert.equal((await f.auth.handle(new Request(env.ALLOWED_ORIGIN+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.test'}}))).status,403);
 assert.equal((await f.auth.handle(new Request(env.ALLOWED_ORIGIN+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie.split(';')[0],Origin:env.ALLOWED_ORIGIN}}))).status,200);assert.equal(await f.auth.user(request),null);
});
test('expired or mismatched OAuth state, JWT claims, hosted domains and unverified email are rejected',async()=>{
 for(const patch of [{email_verified:false},{hd:'evil.test'},{aud:'other'},{iss:'evil.test'},{exp:1},{nonce:'wrong'},{email:'forged@evil.test'}])assert.throws(()=>verifyGoogleClaims({...claims('nonce'),...patch},env,'nonce'));
 assert.equal(verifyGoogleClaims({...claims('nonce'),email:'approved@gmail.com',hd:undefined},env,'nonce').email,'approved@gmail.com');assert.throws(()=>verifyGoogleClaims({...claims('nonce'),email:'unknown@gmail.com',hd:undefined},env,'nonce'));
 const f=authFixture(),start=await begin(f);assert.equal((await f.auth.handle(new Request(env.ALLOWED_ORIGIN+'/api/auth/callback?state='+start.state+'&code=x'))).status,401);f.setNow(Date.now()+601000);assert.equal((await f.auth.handle(new Request(env.ALLOWED_ORIGIN+'/api/auth/callback?state='+start.state+'&code=x',{headers:{Cookie:start.cookie}}))).status,401);
});
const event=(path,method='GET',body,headers={})=>({rawPath:path,rawQueryString:'',headers:{Origin:env.ALLOWED_ORIGIN,'Content-Type':'application/json',...headers},requestContext:{http:{method}},...(body?{body:JSON.stringify(body)}:{})});
test('Lambda preserves multiple cookies, rejects large requests, and replaces forged host/identity headers',async()=>{
 const r=lambdaRequest({...event('/api/workspace','GET',null,{'oai-authenticated-user-email':'admin@stmarobotics.org',Host:'evil.test'}),cookies:['a=1','b=2'],rawQueryString:'x=1'},env);assert.equal(r.url,env.ALLOWED_ORIGIN+'/api/workspace?x=1');assert.equal(r.headers.get('cookie'),'a=1; b=2');assert.equal(r.headers.get('oai-authenticated-user-email'),null);
 assert.throws(()=>lambdaRequest({...event('/api/workspace','PUT'),body:'x'.repeat(4500001)},env),e=>e.status===413);
 const h=new Headers();h.append('Set-Cookie','one=1');h.append('Set-Cookie','two=2');assert.deepEqual((await lambdaResponse(new Response('',{headers:h}))).cookies,['one=1','two=2']);
});
test('AWS role checks use verified sessions and current roster; student moves still require admin approval',async()=>{
 const m=memory();let identity={id:'google:admin',email:'admin@stmarobotics.org'},secretReads=0;
 const api=createAwsHandler({env,...m,ssm:{send:async()=>{secretReads++;throw Error('not configured');}},auth:{handle:async()=>null,user:async()=>identity}});
 const w=normalizeAssignments({version:1,demo:false,materials:[],cots:[],students:[{id:'student',name:'Student',email:'student@stmarobotics.org',active:true}],parts:[{...makeDemo().parts[0],id:'part',quantity:1,completedQty:0,status:'Not Started',owner:'',assignedTo:'Student',notes:'private note',readiness:{drawingReviewed:true,materialReady:true,setupReady:true}}]});
 let r=await api(event('/api/workspace','PUT',{workspace:w,baseRevision:0}));assert.equal(r.statusCode,200);let d=JSON.parse(r.body);
 identity={id:'google:student',email:'student@stmarobotics.org'};assert.equal(JSON.parse((await api(event('/api/session'))).body).role,'member');
 assert.equal((await api(event('/api/onshape/parts'))).statusCode,403);assert.equal(secretReads,0);
 r=await api(event('/api/moves','POST',{id:'part',to:'Cutting',snapshot:moveSnapshot(d.workspace.parts[0]),baseRevision:d.revision},{'oai-authenticated-user-email':env.ADMIN_EMAILS}));assert.equal(r.statusCode,200);d=JSON.parse(r.body);assert.equal(d.workspace.parts[0].status,'Not Started');
 identity=null;r=await api(event('/api/workspace'));assert.equal(JSON.parse(r.body).workspace.parts[0].notes,'');assert.equal((await api(event('/api/workspace','PUT',{workspace:w,baseRevision:d.revision}))).statusCode,401);
 identity={id:'google:admin',email:'admin@stmarobotics.org'};r=await api(event('/api/moves/review','POST',{id:'part',requestId:d.workspace.parts[0].moveRequest.id,decision:'approve',baseRevision:d.revision}));assert.equal(r.statusCode,200);d=JSON.parse(r.body);assert.equal(d.workspace.parts[0].status,'Cutting');
 d.workspace.students[0].active=false;d.workspace.parts[0].assignedTo='';r=await api(event('/api/workspace','PUT',{workspace:d.workspace,baseRevision:d.revision}));assert.equal(r.statusCode,200);
 identity={id:'google:student',email:'student@stmarobotics.org'};assert.equal(JSON.parse((await api(event('/api/session'))).body).publicView,true);
 assert.equal((await api(event('/api/workspace','PUT',{}, {Origin:'https://evil.test'}))).statusCode,403);
});
test('AWS Google sessions use owner-managed admin assignments without a second login or a student roster entry',async()=>{
 const m=memory();let identity={id:'google:owner',email:'admin@stmarobotics.org'};
 const api=createAwsHandler({env,...m,ssm:{send:async()=>{throw Error('No secret needed');}},auth:{handle:async()=>null,user:async()=>identity}});
 const workspace=normalizeAssignments({version:1,demo:false,parts:[],cots:[],materials:[]});
 assert.equal((await api(event('/api/workspace','PUT',{workspace,baseRevision:0}))).statusCode,200);
 assert.equal((await api(event('/api/admin-access','POST',{action:'grant',email:'coach@stmarobotics.org',baseRevision:1}))).statusCode,200);
 identity={id:'google:coach',email:'coach@stmarobotics.org'};
 assert.equal(JSON.parse((await api(event('/api/session'))).body).role,'admin');
 assert.equal((await api(event('/api/admin-access','POST',{action:'grant',email:'student@stmarobotics.org',baseRevision:2}))).statusCode,403);
 identity={id:'google:owner',email:'admin@stmarobotics.org'};
 assert.equal((await api(event('/api/admin-access','POST',{action:'revoke',email:'coach@stmarobotics.org',baseRevision:2}))).statusCode,200);
 identity={id:'google:coach',email:'coach@stmarobotics.org'};
 assert.equal(JSON.parse((await api(event('/api/session'))).body).publicView,true);
});
test('AWS runtime reads scoped secrets only on the server, caches briefly, and never accepts extra settings',async()=>{
 let calls=0,time=0;const readParameter=parameterReader({send:async command=>{calls++;assert.equal(command.input.WithDecryption,true);return {Parameter:{Value:JSON.stringify({ONSHAPE_ACCESS_KEY:'test-key',ONSHAPE_SECRET_KEY:'test-secret'})}};}},()=>time);
 assert.equal((await onshapeEnvironment(env,readParameter)).ONSHAPE_ACCESS_KEY,'test-key');await onshapeEnvironment(env,readParameter);assert.equal(calls,1);time=300001;await onshapeEnvironment(env,readParameter);assert.equal(calls,2);
 await assert.rejects(()=>readParameter('/fmea/google-client-secret'));
 await assert.rejects(()=>onshapeEnvironment(env,async()=>JSON.stringify({ADMIN_EMAILS:'attacker@test'})));
});
