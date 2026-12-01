import test from 'node:test';
import assert from 'node:assert/strict';
import {createPuncherReader} from '../aws/puncher.js';
import {presenceClient} from '../dist/presence-client.js';
import {shopTasks} from '../dist/shop-tasks.js';
import {workspaceApi} from '../worker/workspace-api.js';
import {createHostedApi} from '../server/hosted-api.js';
import {localDatabase} from '../scripts/local-database.mjs';
import {makeDemo,normalizeAssignments,validWorkspace} from '../dist/model.js';
import {moveSnapshot} from '../dist/stage-requests.js';
import {withoutAttendanceLinks} from '../dist/attendance-links.js';
const arn='arn:aws:dynamodb:us-east-2:111111111111:table/puncher-test';
const now='2026-11-30T22:00:00.000Z',cutoff='2026-12-01T04:00:00.000Z';
const fixture=()=>normalizeAssignments({version:1,demo:false,materials:[],cots:[],students:[{id:'alex',name:'Alex',email:'alex@test.local',active:true},{id:'beth',name:'Beth',email:'beth@test.local',active:true}],attendanceLinks:{alex:'google-alex'},parts:[{...makeDemo().parts[0],id:'rail',projectId:'robot-1',quantity:1,status:'Not Started',owner:'',assignedTo:'Alex',completedQty:0,readiness:{drawingReviewed:true,materialReady:true,setupReady:false}}]});
function puncher(){
 const records=new Map(),commands=[],pages={ACTIVE:[],USERS:[]};
 const put=(pk,sk,value)=>records.set(pk+'/'+sk,value);
 put('APP#PUNCHER','SCHEMA',{schemaVersion:2,timezone:'America/Chicago',durationUnit:'seconds'});
 function member(id,extra={}){put('USER#'+id,'METADATA',{memberId:id,displayName:id,active:true,role:'STUDENT',email:'private@example.test',barcode:'123456',...extra});pages.USERS.push({memberId:id});}
 function present(id,extra={}){member(id);pages.ACTIVE.push({memberId:id,sessionId:'session-'+id,cutoffAt:cutoff});put('ATTENDANCE#'+id,'CURRENT',{sessionId:'session-'+id,sessionSk:'SHOP#today#'+id,cutoffAt:cutoff});put('ATTENDANCE#'+id,'SHOP#today#'+id,{memberId:id,sessionId:'session-'+id,status:'active',cutoffAt:cutoff,isMentor:false,...extra});}
 const encode=row=>row?Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='boolean'?{BOOL:v}:typeof v==='number'?{N:String(v)}:{S:v}])):undefined;
 const client={async send(command){commands.push(command);const i=command.input,type=command.constructor.name;assert.ok(['GetItemCommand','QueryCommand'].includes(type));assert.equal(i.TableName,arn);const fields=Object.values(i.ExpressionAttributeNames);assert.ok(!fields.some(f=>['email','barcode','picture','creditedSeconds'].includes(f)));
  if(type==='GetItemCommand')return {Item:encode(records.get(i.Key.pk.S+'/'+i.Key.sk.S))};
  const partition=i.ExpressionAttributeValues[':partition'].S,index=i.ExclusiveStartKey?Number(i.ExclusiveStartKey.sk.S)+1:0;
  return {Items:pages[partition].slice(index,index+1).map(encode),...(index+1<pages[partition].length?{LastEvaluatedKey:{pk:{S:partition},sk:{S:String(index)}}}:{})};
 }};
 return {records,commands,pages,put,present,member,reader:createPuncherReader({tableArn:arn,client,clock:()=>new Date(now)})};
}
test('Puncher reads every page, validates current sessions, excludes expired/disabled/staff and returns a minimal linked presence',async()=>{
 const p=puncher();p.present('google-alex');p.present('new-student');p.present('expired',{cutoffAt:now});p.present('completed',{status:'completed'});p.present('staff');p.records.get('USER#staff/METADATA').role='MENTOR';p.present('removed');p.records.get('USER#removed/METADATA').active=false;p.present('stale');p.records.get('ATTENDANCE#stale/CURRENT').sessionId='replacement';
 const data=await p.reader.presence(fixture());assert.deepEqual(data.presentStudentIds,['alex']);assert.deepEqual(data.unlinked,[{name:'new-student'}]);assert.equal(data.validUntil,'2026-11-30T22:00:15.000Z');assert.doesNotMatch(JSON.stringify(data),/google-alex|barcode|private@example|session-/);assert.ok(p.commands.filter(c=>c.constructor.name==='QueryCommand').length>1);
 const members=await p.reader.members();assert.ok(members.some(m=>m.id==='google-alex'));assert.ok(!members.some(m=>m.id==='staff'||m.id==='removed'));assert.ok(members.every(m=>Object.keys(m).sort().join(',')==='id,name'));
});
test('unsupported Puncher schema and connection failures fail closed, and invalid table names cannot redirect reads',async()=>{
 const p=puncher();p.records.get('APP#PUNCHER/SCHEMA').schemaVersion=3;await assert.rejects(()=>p.reader.presence(fixture()),/schema/);
 assert.throws(()=>createPuncherReader({tableArn:arn+'/index/GSI1'}),/exact/);
 const broken=createPuncherReader({tableArn:arn,client:{send:async()=>{throw Error('private connection detail');}}});await assert.rejects(()=>broken.presence(fixture()));
});
test('shop job suggestions never duplicate jobs, take another student’s work or use old, missing, completed or archived parts',()=>{
 const w=fixture(),p=w.parts[0];p.process='Mill';w.students.push({id:'chris',name:'Chris',active:true});w.parts.push(...['free1','free2','free3'].map(id=>({...p,id,assignedTo:''})),{...p,id:'history',revisionArchived:true},{...p,id:'missing',sourceMissing:true},{...p,id:'done',status:'Done'},{...p,id:'other',projectId:'robot-2',assignedTo:''});w.projects.find(p=>p.id==='robot-2').archived=true;
 const plan=shopTasks(w,['alex','beth','chris']);assert.equal(plan.rows[0].current.id,'rail');assert.equal(plan.rows[1].current.id,'free1');assert.equal(plan.rows[2].current.id,'free2');assert.equal(plan.rows[0].next.id,'free3');const ids=plan.rows.flatMap(r=>[r.current?.id,r.next?.id].filter(Boolean));assert.equal(new Set(ids).size,ids.length);
 w.parts.find(p=>p.id==='free1').moveRequest={studentId:'alex'};assert.ok(!shopTasks(w,['beth']).rows[0].current?.moveRequest);assert.equal(shopTasks(w,['alex'],'robot-2').rows[0].current,null);
});
test('presence expires using elapsed time, clears on failure/hidden display and ignores an old response after reactivation',async()=>{
 let time=0,response=Response.json({source:'Puncher',asOf:now,validUntil:'2026-11-30T22:00:15.000Z',presentStudentIds:['alex'],unlinked:[]});const client=presenceClient({now:()=>time,fetcher:async()=>response.clone()});client.setActive(true);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(client.state.sample.presentStudentIds,['alex']);
 time=15000;response=Response.json({error:'Connection failed'},{status:503});client.tick();assert.equal(client.state.sample,null);await new Promise(resolve=>setImmediate(resolve));assert.match(client.state.error,/failed/);client.setActive(false);assert.equal(client.state.sample,null);
 let complete;const delayed=presenceClient({now:()=>time,fetcher:()=>new Promise(resolve=>{complete=resolve;})});delayed.setActive(true);delayed.setActive(false);complete(Response.json({source:'Puncher',asOf:now,validUntil:cutoff,presentStudentIds:['alex'],unlinked:[]}));await new Promise(resolve=>setImmediate(resolve));assert.equal(delayed.state.sample,null);
});
const req=(path,body,email='admin@test.local',method=body?'POST':'GET')=>new Request('https://team.test'+path,{method,headers:{'Content-Type':'application/json',Origin:'https://team.test','oai-authenticated-user-id':email,'oai-authenticated-user-email':email},...(body?{body:JSON.stringify(body)}:{})});
async function boot(){const env={DB:localDatabase(),ADMIN_EMAILS:'admin@test.local'};const response=await workspaceApi(req('/api/workspace',{workspace:fixture(),baseRevision:0},undefined,'PUT'),env);assert.equal(response.status,200,await response.clone().text());return {env,data:await response.json()};}
const presence=()=>({source:'Puncher',asOf:new Date().toISOString(),validUntil:new Date(Date.now()+15000).toISOString(),presentStudentIds:['alex'],unlinked:[]});
test('attendance is never public; only admins can read the native directory and connection errors reveal no server details',async()=>{
 const {env}=await boot();env.PUNCHER={presence,members:async()=>[{id:'google-alex',name:'Alex'}]};
 const api=createHostedApi({getEnv:()=>env,getWorkspaceDatabase:()=>env.DB,getUser:async()=>null,getAttendance:()=>env.PUNCHER});assert.equal((await api(req('/api/attendance'))).status,401);const board=await (await api(req('/api/workspace'))).json();assert.doesNotMatch(JSON.stringify(board),/attendanceLinks|google-alex/);
 assert.equal((await workspaceApi(req('/api/attendance/members',null,'alex@test.local'),env)).status,403);assert.equal((await workspaceApi(req('/api/attendance',null,'alex@test.local'),env)).status,200);
 env.PUNCHER.presence=async()=>{throw Error('aws secret connection');};const failed=await workspaceApi(req('/api/attendance',null,'alex@test.local'),env);assert.equal(failed.status,503);assert.doesNotMatch(await failed.text(),/secret connection/);
});
test('private attendance links survive student saves and conflicts, cannot be altered by students, and reject duplicate mappings',async()=>{
 const {env,data}=await boot();let student=await (await workspaceApi(req('/api/workspace',null,'alex@test.local'),env)).json();assert.equal(student.workspace.attendanceLinks,undefined);assert.ok(!student.workspace.auditLog.some(a=>a.changes.attendanceLinks));
 student.workspace.parts[0].notes='Checked drawing';const saved=await workspaceApi(req('/api/workspace',{workspace:student.workspace,baseWorkspace:structuredClone(student.workspace),baseRevision:student.revision},'alex@test.local','PUT'),env);assert.equal(saved.status,200,await saved.clone().text());assert.equal((await saved.json()).workspace.attendanceLinks,undefined);
 let admin=await (await workspaceApi(req('/api/workspace'),env)).json();assert.deepEqual(admin.workspace.attendanceLinks,{alex:'google-alex'});
 const forged=withoutAttendanceLinks(admin.workspace);forged.attendanceLinks={alex:'different'};assert.equal((await workspaceApi(req('/api/workspace',{workspace:forged,baseRevision:admin.revision},'alex@test.local','PUT'),env)).status,403);
 assert.equal(validWorkspace({...data.workspace,attendanceLinks:{alex:'same',beth:'same'}}),false);
});
test('admin shop station requests a present student’s next stage, with attribution, preserved counts and later individual approval',async()=>{
 const {env,data}=await boot();let reads=0;env.PUNCHER={presence:async()=>{reads++;return presence();}};
 const body={id:'rail',to:'Cutting',studentId:'alex',snapshot:moveSnapshot(data.workspace.parts[0]),baseRevision:data.revision};let response=await workspaceApi(req('/api/shop/moves',body),env);assert.equal(response.status,200,await response.clone().text());let pending=await response.json();const p=pending.workspace.parts[0];assert.equal(reads,1);assert.equal(p.status,'Not Started');assert.equal(p.completedQty,0);assert.equal(p.moveRequest.worker,'Alex');assert.equal(p.moveRequest.requestedBy,'admin@test.local');assert.equal(p.moveRequest.delegated,true);
 // A student may leave the shop before an admin reviews the completed request.
 env.PUNCHER.presence=async()=>({...presence(),presentStudentIds:[]});response=await workspaceApi(req('/api/moves/review',{id:'rail',requestId:p.moveRequest.id,decision:'approve',baseRevision:pending.revision}),env);assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).workspace.parts[0].status,'Cutting');
});
test('shop actions reject inactive students, absent or stale attendance and duplicate or out-of-order moves',async()=>{
 const {env,data}=await boot(),body={id:'rail',to:'Cutting',studentId:'alex',snapshot:moveSnapshot(data.workspace.parts[0]),baseRevision:data.revision};
 assert.equal((await workspaceApi(req('/api/shop/moves',body),env)).status,503);env.PUNCHER={presence:async()=>({...presence(),presentStudentIds:[]})};assert.equal((await workspaceApi(req('/api/shop/moves',body),env)).status,409);
 env.PUNCHER.presence=async()=>({...presence(),validUntil:now});assert.equal((await workspaceApi(req('/api/shop/moves',body),env)).status,409);env.PUNCHER.presence=async()=>presence();assert.equal((await workspaceApi(req('/api/shop/moves',{...body,studentId:'missing'},'beth@test.local'),env)).status,403);
 assert.equal((await workspaceApi(req('/api/shop/moves',{...body,to:'Done'}),env)).status,400);
 const pending=await (await workspaceApi(req('/api/shop/moves',body,'alex@test.local'),env)).json();assert.equal(pending.workspace.parts[0].moveRequest.delegated,undefined);assert.equal((await workspaceApi(req('/api/shop/moves',{...body,baseRevision:pending.revision}),env)).status,409);
});

test('hosted adapter preserves server identity and queues shop moves using only its configured attendance provider',async()=>{
 const {env,data}=await boot();const api=createHostedApi({getEnv:()=>env,getWorkspaceDatabase:()=>env.DB,getUser:async()=>({id:'verified-admin',email:'admin@test.local',roles:[]}),getAttendance:()=>({presence:async()=>presence(),members:async()=>[{id:'google-alex',name:'Alex'}]})});
 assert.equal((await api(req('/api/attendance'))).status,200);assert.equal((await api(req('/api/attendance/members'))).status,200);
 const body={id:'rail',studentId:'alex',to:'Cutting',snapshot:moveSnapshot(data.workspace.parts[0]),baseRevision:data.revision};const r=await api(req('/api/shop/moves',body,'forged@test.local'));assert.equal(r.status,200,await r.clone().text());const p=(await r.json()).workspace.parts[0];assert.equal(p.moveRequest.requestedBy,'admin@test.local');assert.equal(p.status,'Not Started');
});
test('shop teammates can advance another present student while ordinary mode stays restricted and approval retains both identities',async()=>{
 const {env,data}=await boot();env.PUNCHER={presence:async()=>presence()};
 const body={id:'rail',studentId:'alex',to:'Cutting',snapshot:moveSnapshot(data.workspace.parts[0]),baseRevision:data.revision,delegated:true};
 assert.equal((await workspaceApi(req('/api/moves',body,'beth@test.local'),env)).status,403);
 env.VIEWER_EMAILS='beth@test.local';assert.equal((await workspaceApi(req('/api/shop/moves',body,'beth@test.local'),env)).status,403);delete env.VIEWER_EMAILS;
 let r=await workspaceApi(req('/api/shop/moves',body,'beth@test.local'),env);assert.equal(r.status,200,await r.clone().text());const pending=await r.json(),p=pending.workspace.parts[0];
 assert.equal(p.moveRequest.worker,'Alex');assert.equal(p.moveRequest.requestedBy,'beth@test.local');assert.equal(p.moveRequest.delegated,true);assert.equal(p.moveRequest.source,'shop');assert.equal(p.assignedTo,'Alex');assert.equal(p.status,'Not Started');
 assert.equal((await workspaceApi(req('/api/moves/review',{id:p.id,requestId:p.moveRequest.id,decision:'approve',baseRevision:pending.revision},'beth@test.local'),env)).status,403);
 r=await workspaceApi(req('/api/moves/review',{id:p.id,requestId:p.moveRequest.id,decision:'approve',baseRevision:pending.revision}),env);assert.equal(r.status,200);const approved=(await r.json()).workspace.parts[0];assert.equal(approved.status,'Cutting');assert.equal(approved.assignedTo,'Alex');assert.equal(approved.owner,'Alex');
});
