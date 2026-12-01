import test from 'node:test';
import assert from 'node:assert/strict';
import {localDatabase} from '../scripts/local-database.mjs';
import {workspaceApi} from '../worker/workspace-api.js';
import {makeDemo,normalizeAssignments} from '../dist/model.js';
import {moveSnapshot} from '../dist/stage-requests.js';
import {assignedTasks} from '../dist/dashboards.js';
import {mergeOnshapeBom,selectedBom} from '../dist/onshape-import.js';

const ready={drawingReviewed:true,materialReady:true,setupReady:true};
function fixture(){return normalizeAssignments({version:1,demo:false,materials:[],cots:[],students:[{id:'alex',name:'Alex',email:'alex@test.local',active:true}],parts:[{...makeDemo().parts[0],id:'rail',name:'Rail A',projectId:'robot-1',quantity:1,owner:'',assignedTo:'Alex',status:'Not Started',completedQty:0,readiness:ready}]});}
function req(path,body,email='admin@test.local',method='POST'){return new Request('https://team.test'+path,{method,headers:{'Content-Type':'application/json','oai-authenticated-user-id':email,'oai-authenticated-user-email':email},...(body?{body:JSON.stringify(body)}:{})});}
async function boot(change=()=>{}){const env={DB:localDatabase(),ADMIN_EMAILS:'admin@test.local'},w=fixture();change(w);const r=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:0},undefined,'PUT'),env);assert.equal(r.status,200,await r.clone().text());return {env,data:await r.json()};}
async function move(env,data,to='Cutting',extra={},email='alex@test.local'){return workspaceApi(req('/api/moves',{id:'rail',to,snapshot:moveSnapshot(data.workspace.parts[0]),baseRevision:data.revision,...extra},email),env);}
async function review(env,data,decision='approve',extra={},email='admin@test.local'){return workspaceApi(req('/api/moves/review',{id:'rail',requestId:data.workspace.parts[0].moveRequest?.id,baseRevision:data.revision,decision,...extra},email),env);}
test('each student stage move waits for individual admin approval and keeps verified history',async()=>{
 const {env,data}=await boot();let d=data;
 for(const to of ['Cutting','Finishing','Done']){
  let r=await move(env,d,to,to==='Done'?{completedQty:1}:{});assert.equal(r.status,200,await r.clone().text());let pending=await r.json();
  assert.equal(pending.workspace.parts[0].status,d.workspace.parts[0].status);assert.equal(pending.workspace.parts[0].completedQty,0);assert.equal(pending.workspace.parts[0].moveRequest.worker,'Alex');
  assert.equal((await review(env,pending,'approve',{},'alex@test.local')).status,403);
  r=await review(env,pending);assert.equal(r.status,200,await r.clone().text());d=await r.json();
  const p=d.workspace.parts[0];assert.equal(p.status,to);assert.equal(p.moveRequest,undefined);assert.equal(p.lastMoveReview.reviewedBy,'admin@test.local');assert.equal(p.assignedTo,'Alex');assert.ok(p.history.some(h=>h.worker==='admin@test.local'));assert.ok(d.workspace.auditLog.some(a=>a.actor==='alex@test.local'));
  assert.equal((await review(env,pending)).status,409);
 }
 assert.equal(d.workspace.parts[0].completedQty,1);
});
test('request permissions, linked identity, assignment, readiness and stage order are enforced',async()=>{
 for(const [change,to,email,status] of [
  [()=>{},'Cutting','unlinked@test.local',403],
  [w=>{w.students[0].active=false;w.parts[0].assignedTo='';},'Cutting','alex@test.local',403],
  [w=>{w.students.push({id:'other',name:'Other',active:true});w.parts[0].assignedTo='Other';},'Cutting','alex@test.local',403],
  [w=>w.parts[0].readiness={...ready,materialReady:false},'Cutting','alex@test.local',400],
  [()=>{},'Done','alex@test.local',400],
  [w=>{w.projects[0].archived=true;w.onshapeProjectId='';},'Cutting','alex@test.local',400]
 ]){const {env,data}=await boot(change);assert.equal((await move(env,data,to,{},email)).status,status);}
 const {env,data}=await boot();env.VIEWER_EMAILS='alex@test.local';assert.equal((await move(env,data)).status,403);
});
test('duplicate, stale and forged requests cannot alter the approval queue',async()=>{
 const {env,data}=await boot();assert.equal((await move(env,data,'Cutting',{snapshot:'old'})).status,409);
 const pending=await (await move(env,data)).json();assert.equal((await move(env,pending)).status,409);
 for(const email of ['admin@test.local','alex@test.local']){const w=structuredClone(pending.workspace);delete w.parts[0].moveRequest;assert.equal((await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:pending.revision},email,'PUT'),env)).status,403);}
 const w=structuredClone(pending.workspace);w.parts[0].process='Lathe';const changed=await (await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:pending.revision},undefined,'PUT'),env)).json();assert.equal((await review(env,changed)).status,409);
 assert.equal((await review(env,changed,'return')).status,400);const returned=await (await review(env,changed,'return',{reason:'Check new setup'})).json();assert.equal(returned.workspace.parts[0].status,'Not Started');assert.equal(returned.workspace.parts[0].lastMoveReview.reason,'Check new setup');
 const revised=await (await move(env,returned)).json();assert.equal((await workspaceApi(req('/api/revisions',{id:'rail',baseRevision:revised.revision}),env)).status,409);
});
test('unrelated notes can save while waiting, readiness is admin-only and direct admin moves cancel requests',async()=>{
 const {env,data}=await boot();let d=await (await move(env,data)).json();let w=structuredClone(d.workspace);w.parts[0].notes='Setup checked';let r=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},'alex@test.local','PUT'),env);assert.equal(r.status,200);d=await r.json();
 w=structuredClone(d.workspace);w.parts[0].readiness.setupReady=false;assert.equal((await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},'alex@test.local','PUT'),env)).status,403);
 w=structuredClone(d.workspace);Object.assign(w.parts[0],{status:'Cutting',owner:'Alex'});r=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},undefined,'PUT'),env);assert.equal(r.status,200);d=await r.json();assert.equal(d.workspace.parts[0].moveRequest,undefined);assert.equal(d.workspace.parts[0].lastMoveReview.decision,'cancelled');
});
test('My work excludes historical and archived work and includes pending unassigned claims',()=>{
 const w=fixture(),p=w.parts[0];w.parts=[p,{...p,id:'old',revisionArchived:true},{...p,id:'archived',projectId:'robot-2'},{...p,id:'claim',assignedTo:'',moveRequest:{worker:'Alex'}}];w.projects.find(p=>p.id==='robot-2').archived=true;
 assert.deepEqual(assignedTasks(w,{email:'ALEX@test.local'}).map(p=>p.id),['rail','claim']);
});
test('import batch setup is explicit, scoped to selected current cards, and absent from automatic imports',()=>{
 let w=fixture();w.parts=[];const rows=[{key:'one',number:'7028-26-2-1004',name:'Rail',quantity:2,material:'Aluminum',cad:'https://cad.onshape.com/documents/test/w/test/e/test'},{key:'two',number:'7028-26-2-2004',name:'Plate',quantity:1,material:'Aluminum',cad:'https://cad.onshape.com/documents/test/w/test/e/test'}];let id=0;
 const source={parts:rows,cots:[],projectId:'robot-1'},selected=selectedBom(source,['one']);selected.importSetup={process:'CNC Mill',readiness:ready};let result=mergeOnshapeBom(w,selected,()=>String(++id));assert.equal(result.workspace.parts.length,2);assert.ok(result.workspace.parts.every(p=>p.process==='CNC Mill'&&p.readiness.materialReady));
 w=result.workspace;w.parts.push({...w.parts[0],id:'history',revisionArchived:true,process:'Lathe',readiness:{...ready,setupReady:false}});w.parts.push({...w.parts[0],id:'otherproject',projectId:'robot-2',process:'Lathe'});
 result=mergeOnshapeBom(w,{...selected,importSetup:{process:'Laser',readiness:ready}},()=>String(++id));assert.equal(result.workspace.parts.find(p=>p.id==='history').process,'Lathe');assert.equal(result.workspace.parts.find(p=>p.id==='otherproject').process,'Lathe');
 const automatic=mergeOnshapeBom(fixture(),source,()=>String(++id));assert.ok(automatic.workspace.parts.filter(p=>p.onshape?.key).every(p=>!p.readiness.setupReady&&p.process===''));
 assert.throws(()=>mergeOnshapeBom({...fixture(),parts:[]},{...selected,importSetup:{readiness:ready}},()=>String(++id)),/process/);
});
