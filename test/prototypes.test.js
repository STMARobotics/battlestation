import test from 'node:test';
import assert from 'node:assert/strict';
import {localDatabase} from '../scripts/local-database.mjs';
import {workspaceApi} from '../worker/workspace-api.js';
import {normalizeAssignments,validWorkspace} from '../dist/model.js';
import {projectScope,mergeProject} from '../dist/projects.js';
import {mergeConcurrent} from '../dist/operations.js';
import {prototypeValue,prototypeMemberAssignment} from '../dist/prototypes-model.js';
import {prototypeCards} from '../dist/prototypes.js';
import {publicBoard} from '../server/netlify-api.js';

const shooter=()=>({id:'shooter',projectId:'robot-1',name:'Shooter',status:'Cut and assemble new side plates to test compression.',members:['ryan','elliot','merek'],fields:[
 {id:'compression',label:'Compression',type:'float',unit:'inches',value:0.25},
 {id:'angle',label:'Optimal angle',type:'float',unit:'degrees',value:null},
 {id:'motors',label:'Motors',type:'int',unit:'',value:2},
 {id:'flywheel',label:'Flywheel type',type:'string',unit:'',value:'Grip wheel'}
]});
const initial=()=>normalizeAssignments({version:1,parts:[],materials:[],cots:[],students:['Ryan','Elliot','Merek'].map(name=>({id:name.toLowerCase(),name,active:true,email:name.toLowerCase()+'@team.test'})),prototypes:[shooter()]});
const request=(method,body,role='admin')=>new Request('https://team.test/api/workspace',{method,headers:{'Content-Type':'application/json','oai-authenticated-user-id':role,'oai-authenticated-user-email':role+'@team.test'},...(body?{body:JSON.stringify(body)}:{})});
async function boot(){const env={DB:localDatabase(),ADMIN_EMAILS:'admin@team.test',LEAD_EMAILS:'lead@team.test',VIEWER_EMAILS:'viewer@team.test'};const r=await workspaceApi(request('PUT',{workspace:initial(),baseRevision:0}),env);assert.equal(r.status,200);return {env,data:await r.json()};}

test('inline member entry reuses roster IDs, normalizes new names, and keeps unsaved additions separate',()=>{
 const roster=initial().students,existing=prototypeMemberAssignment(roster,' RYAN ');assert.equal(existing.memberId,'ryan');assert.equal(existing.students,roster);
 const added=prototypeMemberAssignment(roster,'  New   Member  ');assert.equal(added.students.length,4);assert.equal(added.students.at(-1).name,'New Member');assert.equal(added.students.at(-1).active,true);assert.equal(roster.length,3);
 assert.equal(prototypeMemberAssignment(added.students,'new member').memberId,added.memberId);
 for(const name of ['', ' '.repeat(5),'a'.repeat(101)])assert.throws(()=>prototypeMemberAssignment(roster,name));
 assert.throws(()=>prototypeMemberAssignment([{id:'old',name:'Old member',active:false}],'Old member'),/inactive/);
});

test('new members and prototype assignments save together in one admin-only workspace change',async()=>{
 const {env,data}=await boot(),added=prototypeMemberAssignment(data.workspace.students,'New Member');
 const w={...data.workspace,students:added.students,prototypes:[...data.workspace.prototypes,{...shooter(),id:'new-prototype',members:['ryan',added.memberId]}]};
 for(const role of ['member','lead','viewer'])assert.equal((await workspaceApi(request('PUT',{workspace:w,baseRevision:1},role),env)).status,403);
 const response=await workspaceApi(request('PUT',{workspace:w,baseRevision:1}),env);assert.equal(response.status,200);const saved=await response.json();assert.equal(saved.workspace.students.find(s=>s.id===added.memberId).name,'New Member');assert.deepEqual(saved.workspace.prototypes.find(p=>p.id==='new-prototype').members,['ryan',added.memberId]);assert.ok(saved.workspace.auditLog.some(a=>a.kind==='students'&&a.id===added.memberId));
});

test('prototype data supports decimal, integer, text and unmeasured values without losing zero',()=>{
 assert.equal(prototypeValue('0','float'),0);assert.equal(prototypeValue('0.125','float'),0.125);assert.equal(prototypeValue('','int'),null);assert.equal(prototypeValue('2','int'),2);assert.equal(prototypeValue(' Grip wheel ','string'),'Grip wheel');
 for(const [value,type] of [['1.5','int'],['Infinity','float'],['NaN','float'],['9007199254740992','int']])assert.throws(()=>prototypeValue(value,type));
 assert.ok(validWorkspace(initial()));
 for(const mutate of [p=>p.fields[0].value='0.25',p=>p.fields[2].value=1.5,p=>p.fields[1].value=Infinity,p=>p.fields[0].type='boolean',p=>p.fields[0].label=42,p=>p.fields[1].label=' compression ',p=>p.fields.push(null),p=>p.members.push('unknown'),p=>p.members.push('ryan'),p=>p.status=3,p=>p.projectId='missing']){
  const w=initial();mutate(w.prototypes[0]);assert.equal(validWorkspace(w),false);
 }
 const malformed=initial();malformed.prototypes={};assert.equal(validWorkspace(malformed),false);
});

test('legacy backups gain an empty prototype collection and project saves preserve other prototypes',()=>{
 const legacy={version:1,parts:[],materials:[]};assert.ok(validWorkspace(legacy));assert.deepEqual(normalizeAssignments(legacy).prototypes,[]);
 const w=initial();w.prototypes.push({...shooter(),id:'intake',projectId:'robot-2',name:'Intake'});
 const scope=projectScope(w,'robot-1');assert.equal(scope.prototypes.length,1);scope.prototypes[0]={...scope.prototypes[0],status:'Testing'};
 const saved=mergeProject(w,scope,'robot-1');assert.equal(saved.prototypes.find(p=>p.id==='intake').name,'Intake');assert.equal(saved.prototypes.find(p=>p.id==='shooter').status,'Testing');assert.ok(validWorkspace(JSON.parse(JSON.stringify(saved))));
 const {prototypes,...oldScope}=projectScope(w,'robot-1');assert.equal(mergeProject(w,oldScope,'robot-1').prototypes.length,2);
});

test('server persists admin prototype changes and rejects member, lead and viewer creation, edits and removal',async()=>{
 const {env,data}=await boot();
 for(const role of ['member','lead','viewer'])for(const mutate of [w=>w.prototypes.push({...shooter(),id:'intake'}),w=>w.prototypes[0].status='Unauthorized',w=>w.prototypes[0].members=[],w=>w.prototypes[0].fields[0].value=0.5,w=>w.prototypes=[]]){
  const w=structuredClone(data.workspace);mutate(w);assert.equal((await workspaceApi(request('PUT',{workspace:w,baseRevision:1},role),env)).status,403);
 }
 const changed=structuredClone(data.workspace);changed.prototypes[0].status='Testing new side plates';changed.prototypes[0].fields[0].value=0;
 let r=await workspaceApi(request('PUT',{workspace:changed,baseRevision:1}),env);assert.equal(r.status,200);const saved=await r.json();assert.equal(saved.workspace.prototypes[0].fields[0].value,0);assert.ok(saved.workspace.auditLog.some(a=>a.kind==='prototypes'&&a.actor==='admin@team.test'&&a.changes.status));
 r=await workspaceApi(request('GET'),env);assert.equal((await r.json()).workspace.prototypes[0].status,changed.prototypes[0].status);
 const removed={...saved.workspace,prototypes:[]};r=await workspaceApi(request('PUT',{workspace:removed,baseRevision:2}),env);assert.equal(r.status,200);const deletion=await r.json();assert.equal(deletion.workspace.recordTombstones[0].kind,'prototypes');assert.ok(validWorkspace(deletion.workspace));
 const recovered={...deletion.workspace,prototypes:[deletion.workspace.recordTombstones[0].record]};assert.equal((await workspaceApi(request('PUT',{workspace:recovered,baseRevision:3}),env)).status,200);
});

test('inactive assignments are retained but cannot be newly added; roster renames follow stable IDs',async()=>{
 const {env,data}=await boot();const w=structuredClone(data.workspace);w.students[0].active=false;w.students[0].name='Ryan Updated';
 let r=await workspaceApi(request('PUT',{workspace:w,baseRevision:1}),env);assert.equal(r.status,200);const saved=await r.json();assert.match(prototypeCards(saved.workspace.prototypes,saved.workspace.students),/Ryan Updated/);
 saved.workspace.prototypes.push({...shooter(),id:'new'});r=await workspaceApi(request('PUT',{workspace:saved.workspace,baseRevision:2}),env);assert.equal(r.status,400);
});

test('backup restore retains prototype values and legacy restore records removed prototypes for recovery',async()=>{
 const {env,data}=await boot();
 const backup=JSON.parse(JSON.stringify(data.workspace));backup.prototypes[0].fields[0].value=0.375;
 let r=await workspaceApi(request('PUT',{workspace:backup,baseRevision:1,action:'restore'}),env);assert.equal(r.status,200);const saved=await r.json();assert.equal(saved.workspace.prototypes[0].fields[0].value,0.375);
 const {prototypes,...legacy}=saved.workspace;r=await workspaceApi(request('PUT',{workspace:legacy,baseRevision:2,action:'restore'}),env);assert.equal(r.status,200);const restored=await r.json();assert.deepEqual(restored.workspace.prototypes,[]);assert.equal(restored.workspace.recordTombstones[0].record.fields[0].value,0.375);assert.ok(validWorkspace(restored.workspace));
});

test('concurrent prototype edits merge different properties and reject competing measurements or deletion',async()=>{
 const base=initial(),local=structuredClone(base),remote=structuredClone(base);local.prototypes[0].status='Building';remote.prototypes[0].fields[0].value=0.5;
 let merge=mergeConcurrent(base,local,remote);assert.equal(merge.conflicts.length,0);assert.equal(merge.workspace.prototypes[0].status,'Building');assert.equal(merge.workspace.prototypes[0].fields[0].value,0.5);
 local.prototypes[0].fields[0].value=0.75;merge=mergeConcurrent(base,local,remote);assert.equal(merge.conflicts[0].kind,'prototypes');assert.equal(merge.conflicts[0].field,'fields');
 local.prototypes=[];assert.equal(mergeConcurrent(base,local,remote).conflicts[0].field,'record');
 const {env,data}=await boot();const first=structuredClone(data.workspace);first.prototypes[0].fields[0].value=0.5;assert.equal((await workspaceApi(request('PUT',{workspace:first,baseRevision:1}),env)).status,200);
 const second=structuredClone(data.workspace);second.prototypes[0].fields[0].value=0.75;const r=await workspaceApi(request('PUT',{workspace:second,baseWorkspace:data.workspace,baseRevision:1}),env);assert.equal(r.status,409);assert.equal((await r.json()).conflicts[0].kind,'prototypes');
});

test('public cards include assigned names and active projects with no emails or private metadata',()=>{
 const w=initial();w.prototypes[0].secret='private';w.prototypes[0].fields[0].secret='private';w.prototypes.push({...shooter(),id:'archived',projectId:'robot-2'});w.projects.find(p=>p.id==='robot-2').archived=true;
 const publicData=publicBoard(w),serialized=JSON.stringify(publicData);assert.ok(validWorkspace(publicData));assert.equal(publicData.prototypes.length,1);assert.equal(publicData.students.length,3);assert.doesNotMatch(serialized,/@team.test|private|auditLog|recordTombstones/);
});

test('cards escape custom text, show all fields and units, and hide edit controls for viewers',()=>{
 const w=initial();w.prototypes[0].name='<img src=x onerror=alert(1)>';w.prototypes[0].fields[0].value=0;
 const card=prototypeCards(w.prototypes,w.students);assert.doesNotMatch(card,/<img|data-edit-prototype/);assert.match(card,/&lt;img/);assert.match(card,/>0 <span class="prototype-unit">inches/);assert.match(card,/Not measured/);assert.match(card,/Ryan/);assert.match(prototypeCards(w.prototypes,w.students,true),/data-edit-prototype/);
});
