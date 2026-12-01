import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MACHINES,machineState,machineAvailability,machineQueue,stockThicknessKey,validMachineData} from '../dist/machines.js';
import {studentWorkPlan} from '../dist/task-planning.js';
import {shopTasks} from '../dist/shop-tasks.js';
import {makeDemo,normalizeAssignments} from '../dist/model.js';
import {moveSnapshot} from '../dist/stage-requests.js';
import {workspaceApi} from '../worker/workspace-api.js';
import {localDatabase} from '../scripts/local-database.mjs';
import {todoTable} from '../dist/dashboards.js';
import {machineQueues} from '../dist/machine-ui.js';
const ready={drawingReviewed:true,materialReady:true};
function fixture(){const p={...makeDemo().parts[0],projectId:'robot-1',status:'Not Started',owner:'',assignedTo:'',quantity:1,completedQty:0,readiness:ready,process:'CNC Router',stockThickness:'1/8 in',material:'6061 Aluminum'};return normalizeAssignments({version:1,demo:false,cots:[],materials:[],students:[{id:'a',name:'Alex',email:'alex@test.local',active:true},{id:'b',name:'Beth',email:'beth@test.local',active:true}],parts:[{...p,id:'one',name:'Rail A',assignedTo:'Alex'},{...p,id:'two',name:'Rail B',assignedTo:'Beth',stockThickness:'3.175 mm'},{...p,id:'three',name:'Plate',assignedTo:'Beth'},{...p,id:'finish',name:'Deburr bracket',process:'Mill',status:'Finishing',assignedTo:'Beth',owner:'Beth'}]});}
const req=(path,body,email='admin@test.local',method=body?'POST':'GET')=>new Request('https://team.test'+path,{method,headers:{'Content-Type':'application/json','oai-authenticated-user-id':email,'oai-authenticated-user-email':email},...(body?{body:JSON.stringify(body)}:{})});
async function boot(change=()=>{}){const env={DB:localDatabase(),ADMIN_EMAILS:'admin@test.local'},w=fixture();change(w);const r=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:0},undefined,'PUT'),env);assert.equal(r.status,200,await r.clone().text());return {env,data:await r.json()};}
async function send(env,data,path,body,email){const r=await workspaceApi(req(path,{...body,baseRevision:data.revision},email),env);assert.equal(r.status,200,await r.clone().text());return r.json();}
const read=async env=>(await workspaceApi(req('/api/workspace'),env)).json();
const moveBody=(data,id,to)=>({id,to,snapshot:moveSnapshot(data.workspace.parts.find(p=>p.id===id))});
const batchBody=(data,batchId,to)=>({batchId,to,snapshots:Object.fromEntries(data.workspace.parts.map(p=>[p.id,moveSnapshot(p)]))});
async function approve(env,data,id){return send(env,data,'/api/moves/review',{id,requestId:data.workspace.parts.find(p=>p.id===id).moveRequest.id,decision:'approve'});}
test('inventory matches all 12 physical machines, and thickness uses explicit equivalent units without guessing',()=>{
 assert.equal(DEFAULT_MACHINES.length,12);assert.equal(DEFAULT_MACHINES.filter(m=>m.process==='CNC Router').length,1);assert.equal(DEFAULT_MACHINES.filter(m=>m.process==='Mill').length,3);assert.equal(DEFAULT_MACHINES.filter(m=>m.process==='Laser').length,2);assert.equal(DEFAULT_MACHINES.filter(m=>m.process==='Big Laser').length,1);
 assert.equal(stockThicknessKey('1/8 in'),stockThicknessKey('3.175 mm'));assert.equal(stockThicknessKey('.125"'),stockThicknessKey('1/8 inch'));assert.equal(stockThicknessKey('1 1/4 in'),stockThicknessKey('31.75 mm'));for(const value of ['0.125','Aluminum','0 mm','1/0 in','-1 mm'])assert.equal(stockThicknessKey(value),null);assert.notEqual(stockThicknessKey('3 mm'),stockThicknessKey('1/8 in'));assert.equal(validMachineData({...fixture(),machines:[{id:'a',name:'X',process:'Router',active:true}]}),false);
});
test('pending cutting reserves the router globally and to-do suggests finishing instead of waiting',async()=>{
 const {env,data}=await boot();const pending=await send(env,data,'/api/moves',moveBody(data,'one','Cutting'),'alex@test.local');assert.equal(pending.workspace.parts[0].status,'Not Started');assert.equal(machineAvailability(pending.workspace,pending.workspace.parts[2]).available,false);
 const denied=await workspaceApi(req('/api/moves',{...moveBody(pending,'three','Cutting'),baseRevision:pending.revision},'beth@test.local'),env);assert.equal(denied.status,409);
 const plan=studentWorkPlan(pending.workspace,pending.workspace.students[1]);assert.equal(plan.current.id,'finish');assert.ok(plan.waiting.some(p=>p.id==='three'));const html=todoTable(pending.workspace,{email:'beth@test.local'});assert.match(html,/Do now/);assert.match(html,/Deburr bracket/);assert.match(html,/CNC Router in use/);
 const approved=await approve(env,pending,'one');assert.equal(machineAvailability(approved.workspace,approved.workspace.parts[2]).available,false);
});
test('student batches allow one operator for equivalent thickness, preserve assignments until approval and retain each card and log',async()=>{
 const {env,data}=await boot();let d=await send(env,data,'/api/machines/batches/create',{partIds:['one','two'],operatorId:'b'},'alex@test.local');const b=d.workspace.machineBatches.at(-1);assert.equal(b.operatorId,'a');assert.equal(d.workspace.parts[1].assignedTo,'Beth');assert.equal(d.workspace.parts[1].moveRequest,undefined);
 d=await send(env,d,'/api/machines/batches/move',batchBody(d,b.id,'Cutting'),'alex@test.local');assert.ok(d.workspace.parts.slice(0,2).every(p=>p.status==='Not Started'&&p.completedQty===0&&p.moveRequest.worker==='Alex'));assert.equal(machineState(d.workspace).jobs.length,1);assert.equal(new Set(d.workspace.parts.slice(0,2).map(p=>p.machineId)).size,1);
 d=await approve(env,d,'one');d=await approve(env,d,'two');assert.ok(d.workspace.parts.slice(0,2).every(p=>p.status==='Cutting'&&p.assignedTo==='Alex'&&p.history.length));assert.equal(machineState(d.workspace).jobs.length,1);
 d=await send(env,d,'/api/machines/batches/move',batchBody(d,b.id,'Finishing'),'alex@test.local');d=await approve(env,d,'one');assert.equal(machineAvailability(d.workspace,d.workspace.parts[2]).available,false);d=await approve(env,d,'two');assert.equal(machineAvailability(d.workspace,d.workspace.parts[2]).available,true);assert.equal(d.workspace.parts.length,4);assert.ok(d.workspace.auditLog.some(a=>a.actor==='alex@test.local'&&a.changes.machineBatches));
});
test('shop teammates request another operator’s batch without changing operators or bypassing normal mode and capacity checks',async()=>{
 const {env,data}=await boot();let d=await send(env,data,'/api/machines/batches/create',{partIds:['one','two']},'alex@test.local'),batch=d.workspace.machineBatches[0];
 const body={...batchBody(d,batch.id,'Cutting'),baseRevision:d.revision};
 assert.equal((await workspaceApi(req('/api/machines/batches/move',body,'beth@test.local'),env)).status,403);
 env.PUNCHER={presence:async()=>({presentStudentIds:['a'],validUntil:new Date(Date.now()+15000).toISOString()})};
 d=await send(env,d,'/api/shop/batches/move',body,'beth@test.local');assert.equal(d.workspace.machineBatches[0].operatorId,'a');
 assert.ok(d.workspace.parts.slice(0,2).every(p=>p.moveRequest.worker==='Alex'&&p.moveRequest.requestedBy==='beth@test.local'&&p.moveRequest.delegated&&p.status==='Not Started'));
 assert.equal(machineState(d.workspace).jobs.length,1);assert.equal(machineAvailability(d.workspace,d.workspace.parts[2]).available,false);
 assert.match(machineQueues(d.workspace,{identity:{email:'beth@test.local'},shop:true}),/Machine queues/);
 d=await approve(env,d,'one');d=await approve(env,d,'two');assert.ok(d.workspace.parts.slice(0,2).every(p=>p.status==='Cutting'&&p.assignedTo==='Alex'));
 env.PUNCHER.presence=async()=>({presentStudentIds:[],validUntil:new Date(Date.now()+15000).toISOString()});
 assert.equal((await workspaceApi(req('/api/shop/batches/move',{...batchBody(d,batch.id,'Finishing'),baseRevision:d.revision},'beth@test.local'),env)).status,409);
});
test('batch creation rejects mixed thickness/material/process, missing thickness, unavailable parts and stale requests without partial writes',async()=>{
 for(const patch of [{stockThickness:'3 mm'},{stockThickness:''},{material:'Steel'},{process:'Laser'},{readiness:{...ready,materialReady:false}},{sourceMissing:true}]){
  const {env,data}=await boot(w=>Object.assign(w.parts[1],patch));const r=await workspaceApi(req('/api/machines/batches/create',{partIds:['one','two'],baseRevision:data.revision},'alex@test.local'),env);assert.equal(r.status,400,await r.clone().text());assert.equal((await read(env)).workspace.machineBatches,undefined);
 }
 const {env,data}=await boot();let d=await send(env,data,'/api/machines/batches/create',{partIds:['one','two']},'alex@test.local'),b=d.workspace.machineBatches[0];const stale=batchBody(d,b.id,'Cutting');let w=structuredClone(d.workspace);w.parts[1].stockThickness='1/4 in';const saved=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},undefined,'PUT'),env);assert.equal(saved.status,200,await saved.clone().text());d=await saved.json();const rejected=await workspaceApi(req('/api/machines/batches/move',{...stale,baseRevision:d.revision},'alex@test.local'),env);assert.equal(rejected.status,400);assert.ok((await read(env)).workspace.parts.every(p=>!p.moveRequest));
});
test('two simultaneous students cannot claim one machine, and admin workspace edits cannot overbook it',async()=>{
 const {env,data}=await boot();const responses=await Promise.all(['one','three'].map((id,i)=>workspaceApi(req('/api/moves',{...moveBody(data,id,'Cutting'),baseRevision:data.revision},i?'beth@test.local':'alex@test.local'),env)));assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);let d=await read(env);assert.equal(machineState(d.workspace).jobs.length,1);
 const w=structuredClone(d.workspace);const p=w.parts.find(p=>!p.moveRequest&&p.id!=='finish');Object.assign(p,{status:'Cutting',owner:p.assignedTo});let r=await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},undefined,'PUT'),env);assert.equal(r.status,409);assert.equal((await read(env)).revision,d.revision);
 const malicious=structuredClone(d.workspace);malicious.parts[2].machineRunId='join-somebody';r=await workspaceApi(req('/api/workspace',{workspace:malicious,baseRevision:d.revision},undefined,'PUT'),env);assert.equal(r.status,403);
});
test('machine changes, thickness metadata and batch ownership are server-enforced; private batch metadata stays off public screens',async()=>{
 const {env,data}=await boot();let d=await send(env,data,'/api/moves',moveBody(data,'one','Cutting'),'alex@test.local');let w=structuredClone(d.workspace);w.machines=DEFAULT_MACHINES.map(m=>m.id==='router-1'?{...m,active:false}:m);assert.equal((await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},undefined,'PUT'),env)).status,409);
 w=structuredClone(d.workspace);w.parts[1].stockThickness='1/4 in';assert.equal((await workspaceApi(req('/api/workspace',{workspace:w,baseRevision:d.revision},'beth@test.local','PUT'),env)).status,403);
 d=await send(env,d,'/api/machines/batches/create',{partIds:['two','three']},'beth@test.local');const b=d.workspace.machineBatches[0];assert.equal((await workspaceApi(req('/api/machines/batches/cancel',{batchId:b.id,baseRevision:d.revision},'alex@test.local'),env)).status,403);assert.doesNotMatch(machineQueues(d.workspace,{role:'viewer'}),/Machine queues|createdBy/);
});
test('shop suggestions offer a free router to only one student and keep big-laser work separate from small lasers',()=>{
 const w=fixture();w.parts=w.parts.filter(p=>p.id!=='finish');w.parts.forEach(p=>p.assignedTo='');const plan=shopTasks(w,['a','b']);assert.equal(plan.rows.filter(r=>r.current).length,1);
 w.parts.push({...w.parts[0],id:'laser',process:'Laser',status:'Cutting',owner:'Alex'},{...w.parts[0],id:'big',process:'Big Laser'});assert.equal(machineAvailability(w,w.parts.at(-1)).available,true);assert.equal(machineQueue(w,'CNC Router').length,3);
});
