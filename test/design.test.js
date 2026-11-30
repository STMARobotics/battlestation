import test from 'node:test';
import assert from 'node:assert/strict';
import {localDatabase} from '../scripts/local-database.mjs';
import {workspaceApi} from '../worker/workspace-api.js';
import {normalizeAssignments,validWorkspace} from '../dist/model.js';
import {projectScope,mergeProject} from '../dist/projects.js';
import {mergeConcurrent} from '../dist/operations.js';
import {validDesignCad} from '../dist/design-model.js';
import {designCards} from '../dist/design.js';
import {publicBoard} from '../server/netlify-api.js';

const subsystem=()=>({id:'shooter-design',projectId:'robot-1',name:'Shooter',cad:'https://cad.onshape.com/documents/example',responsibleId:'ryan',reviewNotes:'Check side plate clearance.\nConfirm compression before machining.',lastReview:'2026-11-30'});
const initial=()=>normalizeAssignments({version:1,parts:[],materials:[],cots:[],students:[{id:'ryan',name:'Ryan',active:true,email:'ryan@team.test'},{id:'elliot',name:'Elliot',active:true}],designs:[subsystem()]});
const request=(method,body,role='admin')=>new Request('https://team.test/api/workspace',{method,headers:{'Content-Type':'application/json','oai-authenticated-user-id':role,'oai-authenticated-user-email':role+'@team.test'},...(body?{body:JSON.stringify(body)}:{})});
async function boot(){const env={DB:localDatabase(),ADMIN_EMAILS:'admin@team.test',LEAD_EMAILS:'lead@team.test',VIEWER_EMAILS:'viewer@team.test'};const r=await workspaceApi(request('PUT',{workspace:initial(),baseRevision:0}),env);assert.equal(r.status,200);return {env,data:await r.json()};}

test('design validation requires valid links, a single roster member and real review dates while accepting drafts and old backups',()=>{
 assert.ok(validWorkspace(initial()));
 const legacy={version:1,parts:[],materials:[]};assert.ok(validWorkspace(legacy));assert.deepEqual(normalizeAssignments(legacy).designs,[]);
 const draft=initial();Object.assign(draft.designs[0],{cad:'',responsibleId:'',reviewNotes:'',lastReview:''});assert.ok(validWorkspace(draft));
 for(const mutate of [d=>d.name=' ',d=>d.responsibleId=['ryan','elliot'],d=>d.responsibleId='missing',d=>d.cad='javascript:alert(1)',d=>d.cad='data:text/html,test',d=>d.cad='https://user:secret@example.test',d=>d.lastReview='',d=>d.lastReview='2026-02-30',d=>d.lastReview='not a date',d=>d.reviewNotes=42,d=>d.projectId='missing']){
  const w=initial();mutate(w.designs[0]);assert.equal(validWorkspace(w),false);
 }
 for(const designs of [{},[null],[subsystem(),subsystem()]]){const w=initial();w.designs=designs;assert.equal(validWorkspace(w),false);}
 assert.equal(validDesignCad('http://example.test/cad'),true);assert.equal(validDesignCad('relative/cad'),false);
});

test('design project edits preserve prototypes and other projects, including saves from older callers',()=>{
 const w=initial();w.designs.push({...subsystem(),id:'intake-design',name:'Intake',projectId:'robot-2'});w.prototypes=[{id:'p',projectId:'robot-1',name:'Shooter prototype',members:[],status:'Testing',fields:[]}];
 const scope=projectScope(w,'robot-1');assert.equal(scope.designs.length,1);scope.designs[0]={...scope.designs[0],reviewNotes:'Approved clearance.'};
 const saved=mergeProject(w,scope,'robot-1');assert.equal(saved.designs.length,2);assert.equal(saved.designs.find(d=>d.id==='intake-design').name,'Intake');assert.deepEqual(saved.prototypes,w.prototypes);
 const {designs,...oldScope}=projectScope(w,'robot-1');assert.equal(mergeProject(w,oldScope,'robot-1').designs.length,2);assert.ok(validWorkspace(JSON.parse(JSON.stringify(saved))));
});

test('server persists admin design edits and blocks member, lead and viewer creation, updates and removal',async()=>{
 const {env,data}=await boot();
 for(const role of ['member','lead','viewer'])for(const mutate of [w=>w.designs.push({...subsystem(),id:'new'}),w=>w.designs[0].name='Unauthorized',w=>w.designs[0].cad='https://example.test/other',w=>w.designs[0].responsibleId='elliot',w=>w.designs[0].reviewNotes='Unauthorized',w=>w.designs[0].lastReview='2026-11-29',w=>w.designs=[]]){
  const w=structuredClone(data.workspace);mutate(w);assert.equal((await workspaceApi(request('PUT',{workspace:w,baseRevision:1},role),env)).status,403);
 }
 const changed=structuredClone(data.workspace);changed.designs[0].reviewNotes='Clearance approved.';changed.designs[0].lastReview='2026-11-29';
 let r=await workspaceApi(request('PUT',{workspace:changed,baseRevision:1}),env);assert.equal(r.status,200);const saved=await r.json();assert.ok(saved.workspace.auditLog.some(a=>a.kind==='designs'&&a.actor==='admin@team.test'&&a.changes.reviewNotes));
 r=await workspaceApi(request('GET'),env);assert.equal((await r.json()).workspace.designs[0].reviewNotes,'Clearance approved.');
 for(const role of ['member','lead','viewer']){r=await workspaceApi(request('GET',undefined,role),env);assert.equal(r.status,200);assert.equal((await r.json()).workspace.designs[0].lastReview,'2026-11-29');}
 assert.equal((await workspaceApi(request('PUT',{workspace:saved.workspace,baseRevision:2},'member'),env)).status,200);
});

test('inactive responsible members can remain assigned but cannot be newly selected; names track the roster',async()=>{
 const {env,data}=await boot();const w=structuredClone(data.workspace);w.students[0].active=false;w.students[0].name='Ryan Updated';
 let r=await workspaceApi(request('PUT',{workspace:w,baseRevision:1}),env);assert.equal(r.status,200);const saved=await r.json();assert.match(designCards(saved.workspace.designs,saved.workspace.students),/Ryan Updated/);
 saved.workspace.designs.push({...subsystem(),id:'new'});r=await workspaceApi(request('PUT',{workspace:saved.workspace,baseRevision:2}),env);assert.equal(r.status,400);
});

test('design removal, recovery and backup restore preserve CAD, responsibility and review dates',async()=>{
 const {env,data}=await boot();let r=await workspaceApi(request('PUT',{workspace:{...data.workspace,designs:[]},baseRevision:1}),env);assert.equal(r.status,200);const removed=await r.json();assert.equal(removed.workspace.recordTombstones[0].kind,'designs');assert.ok(validWorkspace(removed.workspace));
 const recovered={...removed.workspace,designs:[removed.workspace.recordTombstones[0].record]};r=await workspaceApi(request('PUT',{workspace:recovered,baseRevision:2}),env);assert.equal(r.status,200);const saved=await r.json();assert.deepEqual(saved.workspace.designs,data.workspace.designs);
 const {designs,...legacy}=saved.workspace;r=await workspaceApi(request('PUT',{workspace:legacy,baseRevision:3,action:'restore'}),env);assert.equal(r.status,200);assert.deepEqual((await r.json()).workspace.designs,[]);
 r=await workspaceApi(request('PUT',{workspace:JSON.parse(JSON.stringify(saved.workspace)),baseRevision:4,action:'restore'}),env);assert.equal(r.status,200);assert.deepEqual((await r.json()).workspace.designs,data.workspace.designs);
});

test('design conflict resolution merges unrelated properties and rejects conflicting reviews or deletion',async()=>{
 const base=initial(),local=structuredClone(base),remote=structuredClone(base);local.designs[0].responsibleId='elliot';remote.designs[0].reviewNotes='Review from another admin';
 let merged=mergeConcurrent(base,local,remote);assert.equal(merged.conflicts.length,0);assert.equal(merged.workspace.designs[0].responsibleId,'elliot');assert.equal(merged.workspace.designs[0].reviewNotes,remote.designs[0].reviewNotes);
 local.designs[0].reviewNotes='My review';assert.equal(mergeConcurrent(base,local,remote).conflicts[0].field,'reviewNotes');local.designs=[];assert.equal(mergeConcurrent(base,local,remote).conflicts[0].field,'record');
 const {env,data}=await boot();const first=structuredClone(data.workspace);first.designs[0].reviewNotes='First review';assert.equal((await workspaceApi(request('PUT',{workspace:first,baseRevision:1}),env)).status,200);
 const second=structuredClone(data.workspace);second.designs[0].reviewNotes='Competing review';const r=await workspaceApi(request('PUT',{workspace:second,baseWorkspace:data.workspace,baseRevision:1}),env);assert.equal(r.status,409);assert.equal((await r.json()).conflicts[0].kind,'designs');
});

test('public design cards allowlist display fields and assigned names without emails, archived cards or private metadata',()=>{
 const w=initial();w.designs[0].privateField='secret';w.designs.push({...subsystem(),id:'archived',projectId:'robot-2'});w.projects.find(p=>p.id==='robot-2').archived=true;
 const data=publicBoard(w);assert.ok(validWorkspace(data));assert.deepEqual(data.designs,[subsystem()]);assert.deepEqual(data.students,[{id:'ryan',name:'Ryan',active:true}]);assert.doesNotMatch(JSON.stringify(data),/secret|@team.test|auditLog|recordTombstones/);
});

test('design card markup escapes names and review paragraphs, provides safe CAD links and hides admin controls for viewers',()=>{
 const w=initial();w.designs[0].name='<img src=x onerror=alert(1)>';w.designs[0].reviewNotes='<script>bad()</script>\nCheck clearance.';
 const html=designCards(w.designs,w.students);assert.doesNotMatch(html,/<img|<script>|data-edit-design/);assert.match(html,/&lt;script&gt;/);assert.match(html,/target="_blank" rel="noopener noreferrer"/);assert.match(html,/<time datetime="2026-11-30">/);assert.match(html,/Ryan/);assert.match(designCards(w.designs,w.students,true),/data-edit-design/);
 const draft={...subsystem(),cad:'javascript:alert(1)',responsibleId:'',reviewNotes:'',lastReview:''};const empty=designCards([draft],w.students);assert.doesNotMatch(empty,/href=/);assert.match(empty,/No CAD link yet/);assert.match(empty,/Not assigned/);assert.match(empty,/Not reviewed yet/);
});
