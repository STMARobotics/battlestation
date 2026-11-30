import test from 'node:test';
import assert from 'node:assert/strict';
import {assignProjectSubsystems,projectSubsystemRules,subsystemAssignment} from '../dist/subsystem-rules.js';
import {normalizeAssignments,makeDemo,validWorkspace} from '../dist/model.js';
import {mergeOnshapeBom} from '../dist/onshape-import.js';
import {workspaceApi} from '../worker/workspace-api.js';
import {localDatabase} from '../scripts/local-database.mjs';
import {createPartRevision} from '../dist/part-revisions.js';
import {initSubsystemAssignments} from '../dist/subsystem-ui.js';
const seed=()=>{const w=normalizeAssignments({version:1,demo:false,materials:[],cots:[],parts:[],students:[{id:'alex',name:'Alex',active:true}]});const p={...makeDemo().parts[0],id:'rail',projectId:'robot-1',number:'7028-26-2-1004',status:'Cutting',owner:'Alex',assignedTo:'Alex',readiness:{drawingReviewed:true,materialReady:true,setupReady:true}};return {...w,parts:[p,{...p,id:'plate',number:'7028-26-2-2008'},{...p,id:'other-project',projectId:'robot-2'},{...p,id:'legacy-number',number:'7028-DR-001'}]};};
test('students receive no assignment editor markup and cannot submit its handler',async()=>{
 let admin=true,saves=0;
 const root={innerHTML:'',hidden:true,open:false,querySelectorAll:()=>[],querySelector:()=>({textContent:''})};
 const ui=initSubsystemAssignments({root,getWorkspace:seed,getProject:()=> 'robot-1',canManage:()=>admin,save:()=>{saves++;return true;},onChanged(){}});
 ui.render(true);assert.ok(root.innerHTML.includes('Subsystem for code 1'));
 admin=false;ui.render(true);assert.equal(root.hidden,true);assert.equal(root.innerHTML,'');
 await root.onsubmit({preventDefault(){}});assert.equal(saves,0);
 const fallback=initSubsystemAssignments({root,getWorkspace:()=>{throw Error('Must not read settings');},getProject:()=> 'robot-1',save(){},onChanged(){}});
 fallback.render(true);assert.equal(root.innerHTML,'');
});
test('starter subsystem names are project-specific once saved, with blank mappings disabling a default',()=>{
 const w=seed();assert.equal(subsystemAssignment(w,'robot-1','7028-26-2-1004'),'Drivetrain');
 const r=assignProjectSubsystems(w,'robot-1',{'1':'Drive base','2':'Collector'});
 assert.equal(subsystemAssignment(r.workspace,'robot-1','7028-26-2-1004'),'Drive base');assert.equal(subsystemAssignment(r.workspace,'robot-2','7028-26-2-1004'),'Drivetrain');
 assert.equal(subsystemAssignment(r.workspace,'robot-1','7028-26-2-3001'),'');assert.equal(subsystemAssignment(w,'robot-1','7028-DR-001'),'');assert.ok(validWorkspace(r.workspace));
 assert.equal(projectSubsystemRules(w,'robot-1')['4'],'Shooter');
});
test('bulk assignment updates only matching current cards in one project, preserving production work and old versions',()=>{
 const w=createPartRevision(seed(),'rail',()=> 'rail-v2').workspace,snapshot=structuredClone(w);
 const r=assignProjectSubsystems(w,'robot-1',{'1':'Drive base','2':'Collector'});assert.equal(r.changed,2);assert.deepEqual(w,snapshot);
 for(const p of r.workspace.parts){const old=w.parts.find(x=>x.id===p.id);const {subsystem,...rest}=p;const {subsystem:oldSubsystem,...oldRest}=old;assert.deepEqual(rest,oldRest);}
 assert.deepEqual(r.workspace.parts.find(p=>p.id==='rail'),w.parts.find(p=>p.id==='rail'));assert.equal(r.workspace.parts.find(p=>p.id==='rail-v2').subsystem,'Drive base');
 assert.equal(r.workspace.parts.find(p=>p.id==='other-project').subsystem,'Drivetrain');assert.equal(r.workspace.parts.find(p=>p.id==='legacy-number').subsystem,'Drivetrain');
 assert.equal(assignProjectSubsystems(r.workspace,'robot-1',{'1':'Drive base','2':'Collector'}).changed,0);
 assert.equal(assignProjectSubsystems(r.workspace,'robot-1',{}).workspace.parts.find(p=>p.id==='plate').subsystem,'Collector');
 assert.throws(()=>assignProjectSubsystems(w,'missing',{'1':'Drive'}));assert.throws(()=>assignProjectSubsystems(w,'robot-1',{'11':'Drive'}));
});
test('later BOM imports reuse the project mapping without touching other project records',()=>{
 const w=assignProjectSubsystems(seed(),'robot-1',{'3':'Feeder'}).workspace;
 const p={key:'new-cad',number:'7028-26-2-3007',name:'Feeder plate',material:'Aluminum',cad:'https://cad.onshape.com/documents/a',quantity:1};
 const r=mergeOnshapeBom(w,{parts:[p],cots:[],projectId:'robot-1',subsystemRules:projectSubsystemRules(w,'robot-1')});
 assert.equal(r.workspace.parts.find(p=>p.onshape?.key==='new-cad').subsystem,'Feeder');assert.deepEqual(r.workspace.parts.find(p=>p.id==='other-project'),w.parts.find(p=>p.id==='other-project'));
});
const request=(method,body,email='admin@test')=>new Request('https://team.test/api/workspace',{method,headers:{'Content-Type':'application/json','oai-authenticated-user-id':email,'oai-authenticated-user-email':email},...(body?{body:JSON.stringify(body)}:{})});
test('only admins save mapping changes, with an audit entry even when no current cards match',async()=>{
 const env={DB:localDatabase(),ADMIN_EMAILS:'admin@test'};
 let r=await workspaceApi(request('PUT',{workspace:seed(),baseRevision:0}),env);assert.equal(r.status,200);const original=await r.json();
 const next=assignProjectSubsystems(original.workspace,'robot-1',{'9':'Miscellaneous'}).workspace;
 r=await workspaceApi(request('PUT',{workspace:next,baseRevision:original.revision},'student@test'),env);assert.equal(r.status,403);
 r=await workspaceApi(request('PUT',{workspace:next,baseRevision:original.revision}),env);assert.equal(r.status,200);const saved=await r.json();assert.ok(saved.workspace.auditLog.some(a=>a.name==='Subsystem assignments'&&a.actor==='admin@test'));assert.equal(saved.workspace.subsystemRules['robot-1']['9'],'Miscellaneous');
});
