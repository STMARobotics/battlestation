import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceApi} from '../worker/workspace-api.js';
import {createHostedApi} from '../server/hosted-api.js';
import {localDatabase} from '../scripts/local-database.mjs';
import {normalizeAssignments,makeDemo,validWorkspace} from '../dist/model.js';
import {moveSnapshot} from '../dist/stage-requests.js';
import {pendingScrap,scrapNotifications} from '../dist/scrap.js';
import {machineState} from '../dist/machines.js';
const origin='https://app.test';
const req=(path,body,email='alex@team.test',method=body?'POST':'GET')=>new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json','oai-authenticated-user-id':email,'oai-authenticated-user-email':email},...(body?{body:JSON.stringify(body)}:{})});
async function boot(change=()=>{}){
 const p={...makeDemo().parts[0],id:'rail',projectId:'robot-1',name:'Rail A',status:'Finishing',quantity:1,completedQty:0,scrapQty:0,assignedTo:'Alex',owner:'Alex',process:'CNC Router',material:'Aluminum',stockThickness:'1/8 in',readiness:{drawingReviewed:true,materialReady:true},history:[{at:'2026-11-30T10:00:00Z',worker:'alex@team.test',label:'Original work'}]};
 const w=normalizeAssignments({version:1,demo:false,parts:[p],cots:[],materials:[],students:[{id:'alex',name:'Alex',email:'alex@team.test',active:true},{id:'beth',name:'Beth',email:'beth@team.test',active:true}]});change(w);
 const env={DB:localDatabase(),ADMIN_EMAILS:'admin@team.test'};
 const response=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:0},'admin@team.test','PUT'),env);assert.equal(response.status,200,await response.clone().text());return {env,data:await response.json()};
}
const scrapBody=d=>({id:'rail',snapshot:moveSnapshot(d.workspace.parts[0]),baseRevision:d.revision});
const read=async env=>(await workspaceApi(req('/api/workspace',null,'admin@team.test'),env)).json();
test('scrapping increments once, requeues the same card, preserves identity and logs, and notifies admins',async()=>{
 const {env,data}=await boot(w=>{w.parts[0].status='Done';w.parts[0].completedQty=1;w.parts[0].scrapQty=2;});
 const original=data.workspace.parts[0],body=scrapBody(data);const response=await workspaceApi(req('/api/scrap',body),env);assert.equal(response.status,200,await response.clone().text());const d=await response.json(),p=d.workspace.parts[0];
 assert.equal(d.workspace.parts.length,1);assert.equal(p.id,original.id);assert.equal(p.status,'Not Started');assert.equal(p.scrapQty,3);assert.equal(p.completedQty,0);assert.equal(p.assignedTo,'Alex');assert.equal(p.number,original.number);assert.equal(p.owner,'');assert.equal(p.revisionNumber,original.revisionNumber);assert.ok(p.history.some(h=>h.label==='Original work'));assert.ok(p.history.some(h=>h.label.includes('Scrapped 1')));assert.equal(p.scrapEvents[0].by,'alex@team.test');
 assert.equal(pendingScrap(d.workspace).length,1);assert.match(scrapNotifications(d.workspace),/Rail A|Acknowledge/);assert.equal(validWorkspace(d.workspace),true);
 assert.equal((await workspaceApi(req('/api/scrap',body),env)).status,409);assert.equal((await read(env)).workspace.parts[0].scrapQty,3);
});
test('permissions follow own-part rules in ordinary mode and delegate only through the shop route',async()=>{
 const {env,data}=await boot();const body=scrapBody(data);
 assert.equal((await workspaceApi(req('/api/scrap',{...body,studentId:'alex',delegated:true},'beth@team.test'),env)).status,403);
 env.VIEWER_EMAILS='beth@team.test';assert.equal((await workspaceApi(req('/api/shop/scrap',{...body,studentId:'alex'},'beth@team.test'),env)).status,403);delete env.VIEWER_EMAILS;
 assert.equal((await workspaceApi(req('/api/shop/scrap',{...body,studentId:'alex'},'beth@team.test'),env)).status,409);
 env.PUNCHER={presence:async()=>({presentStudentIds:['alex'],validUntil:new Date(Date.now()+15000).toISOString()})};
 const response=await workspaceApi(req('/api/shop/scrap',{...body,studentId:'alex'},'beth@team.test'),env);assert.equal(response.status,200);const p=(await response.json()).workspace.parts[0];assert.equal(p.scrapEvents[0].by,'beth@team.test');assert.equal(p.assignedTo,'Alex');
 const admin=await boot();assert.equal((await workspaceApi(req('/api/scrap',scrapBody(admin.data),'admin@team.test'),admin.env)).status,200);
});
test('the optional scrap reason is saved, escaped in admin notifications and retained after acknowledgement',async()=>{
 const {env,data}=await boot(),reason='Wrong hole <size> & finish';
 const response=await workspaceApi(req('/api/scrap',{...scrapBody(data),reason:'  '+reason+'  '}),env);assert.equal(response.status,200);let d=await response.json();
 const p=d.workspace.parts[0];assert.equal(p.scrapEvents[0].reason,reason);assert.ok(p.history.some(h=>h.label.includes(reason)));assert.equal(validWorkspace(d.workspace),true);
 const html=scrapNotifications(d.workspace);assert.match(html,/Wrong hole &lt;size&gt; &amp; finish/);assert.doesNotMatch(html,/<size>/);
 const ack=await workspaceApi(req('/api/scrap/acknowledge',{id:p.id,eventId:p.scrapEvents[0].id,baseRevision:d.revision},'admin@team.test'),env);assert.equal(ack.status,200);d=await ack.json();assert.equal(d.workspace.parts[0].scrapEvents[0].reason,reason);
});
test('blank reasons are optional and invalid or oversized reasons cannot change counts',async()=>{
 const {env,data}=await boot();
 for(const reason of [null,42,{},'x'.repeat(1001)])assert.equal((await workspaceApi(req('/api/scrap',{...scrapBody(data),reason}),env)).status,400);
 assert.equal((await read(env)).workspace.parts[0].scrapQty,0);
 const response=await workspaceApi(req('/api/scrap',{...scrapBody(data),reason:'   '}),env);assert.equal(response.status,200);const p=(await response.json()).workspace.parts[0];assert.equal(p.scrapQty,1);assert.equal(p.scrapEvents[0].reason,undefined);
});
test('scrapping pending cutting cancels its request and releases only this card’s machine claim',async()=>{
 const {env,data}=await boot(w=>{w.parts[0].status='Not Started';w.parts[0].owner='';});
 let r=await workspaceApi(req('/api/moves',{...scrapBody(data),to:'Cutting'}),env);assert.equal(r.status,200);const pending=await r.json();assert.equal(machineState(pending.workspace).jobs.length,1);
 r=await workspaceApi(req('/api/scrap',scrapBody(pending)),env);assert.equal(r.status,200,await r.clone().text());const d=await r.json(),p=d.workspace.parts[0];assert.equal(p.moveRequest,undefined);assert.equal(p.lastMoveReview.decision,'cancelled');assert.equal(p.scrapEvents[0].cancelledRequest.to,'Cutting');assert.equal(machineState(d.workspace).jobs.length,0);assert.equal(p.machineId,'');
});
test('scrapping one active batch card preserves the other cards and their machine reservation',async()=>{
 const {env,data}=await boot(w=>{const p=w.parts[0];p.status='Not Started';p.owner='';w.parts.push({...p,id:'other',name:'Rail B'});});
 let d=await(await workspaceApi(req('/api/machines/batches/create',{partIds:['rail','other'],baseRevision:data.revision}),env)).json();const batch=d.workspace.machineBatches[0];
 let r=await workspaceApi(req('/api/machines/batches/move',{batchId:batch.id,to:'Cutting',snapshots:Object.fromEntries(d.workspace.parts.map(p=>[p.id,moveSnapshot(p)])),baseRevision:d.revision}),env);assert.equal(r.status,200);d=await r.json();
 for(const id of ['rail','other']){r=await workspaceApi(req('/api/moves/review',{id,requestId:d.workspace.parts.find(p=>p.id===id).moveRequest.id,decision:'approve',baseRevision:d.revision},'admin@team.test'),env);assert.equal(r.status,200);d=await r.json();}
 const response=await workspaceApi(req('/api/scrap',scrapBody(d)),env);assert.equal(response.status,200,await response.clone().text());d=await response.json();assert.deepEqual(d.workspace.machineBatches[0].partIds,['other']);assert.equal(d.workspace.parts[1].status,'Cutting');assert.equal(d.workspace.parts[1].machineId,'router-1');assert.equal(machineState(d.workspace).jobs.length,1);
 r=await workspaceApi(req('/api/scrap',{id:'other',snapshot:moveSnapshot(d.workspace.parts[1]),baseRevision:d.revision}),env);assert.equal(r.status,200);d=await r.json();assert.ok(d.workspace.machineBatches[0].cancelledAt);assert.equal(machineState(d.workspace).jobs.length,0);assert.equal(d.workspace.parts.length,2);
});
test('admin acknowledgement is persistent, cannot be forged by students and preserves scrap quantity',async()=>{
 const {env,data}=await boot();const pending=await(await workspaceApi(req('/api/scrap',scrapBody(data)),env)).json(),p=pending.workspace.parts[0],body={id:p.id,eventId:p.scrapEvents[0].id,baseRevision:pending.revision};
 assert.equal((await workspaceApi(req('/api/scrap/acknowledge',body),env)).status,403);
 const forged=structuredClone(pending.workspace);forged.parts[0].scrapEvents[0].acknowledgedAt=new Date().toISOString();forged.parts[0].scrapEvents[0].acknowledgedBy='admin@team.test';assert.equal((await workspaceApi(req('/api/workspace',{workspace:forged,baseRevision:pending.revision},'admin@team.test','PUT'),env)).status,403);
 const ack=await workspaceApi(req('/api/scrap/acknowledge',body,'admin@team.test'),env);assert.equal(ack.status,200);const d=await ack.json();assert.equal(pendingScrap(d.workspace).length,0);assert.equal(d.workspace.parts[0].scrapQty,1);assert.equal(d.workspace.parts[0].scrapEvents[0].acknowledgedBy,'admin@team.test');
});
test('partial batches keep already-good pieces and historical cards or archived projects cannot be scrapped',async()=>{
 const {env,data}=await boot(w=>{w.parts[0].quantity=4;w.parts[0].completedQty=2;});let r=await workspaceApi(req('/api/scrap',scrapBody(data)),env);assert.equal(r.status,200);assert.equal((await r.json()).workspace.parts[0].completedQty,2);
 const archived=await boot(w=>{w.projects[0].archived=true;w.onshapeProjectId='';});assert.equal((await workspaceApi(req('/api/scrap',scrapBody(archived.data)),archived.env)).status,400);
 const revision=await boot();r=await workspaceApi(req('/api/revisions',{id:'rail',baseRevision:revision.data.revision},'admin@team.test'),revision.env);assert.equal(r.status,200);const historical=await r.json();assert.equal((await workspaceApi(req('/api/scrap',scrapBody(historical)),revision.env)).status,400);
});
test('hosted routes keep scrap reports private from public viewers and require same-origin signed-in writes',async()=>{
 const {env,data}=await boot();let user={id:'alex',email:'alex@team.test',roles:['member']};
 const api=createHostedApi({getEnv:()=>env,getWorkspaceDatabase:()=>env.DB,getUser:async()=>user});
 const forged=req('/api/scrap',scrapBody(data));forged.headers.set('Origin','https://evil.test');assert.equal((await api(forged)).status,403);
 let r=await api(req('/api/scrap',scrapBody(data)));assert.equal(r.status,200);
 user=null;const view=await(await api(req('/api/workspace',null))).json();assert.equal(view.workspace.parts[0].scrapQty,1);assert.equal(view.workspace.parts[0].scrapEvents,undefined);assert.doesNotMatch(JSON.stringify(view),/alex@team|cancelledRequest/);assert.equal((await api(req('/api/scrap',scrapBody(data)))).status,401);
});
