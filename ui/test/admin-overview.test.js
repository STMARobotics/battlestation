import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {makeDemo,normalizeAssignments,validWorkspace} from '../src/model.js';
import {adminOverview} from '../src/admin-overview.js';
import {projectTimeline,subsystemProgress,currentProjectParts} from '../src/planning.js';
import {workspaceApi} from '../../service/src/workspace-api.js';
import {memoryStore} from './memory-store.js';
import {scrapTotal} from '../src/scrap.js';
import {moveSnapshot} from '../src/stage-requests.js';
function fixture(){const p={...makeDemo().parts[0],projectId:'robot-1',status:'Not Started',readiness:{drawingReviewed:true,materialReady:true},quantity:4,completedQty:0,owner:'',assignedTo:'',plannedStart:'',due:'',subsystem:'Drivetrain'};return normalizeAssignments({version:1,demo:false,materials:[],cots:[],parts:[{...p,id:'planned',plannedStart:'2026-11-29',due:'2026-12-08',completedQty:1},{...p,id:'due-only',due:'2026-12-04'},{...p,id:'actual',status:'Cutting',quantity:2,owner:'Alex',assignedTo:'Alex',history:[{at:'2026-11-28T20:00:00Z',label:'Cutting',worker:'Alex'}]},{...p,id:'undated',subsystem:'Intake'},{...p,id:'other',projectId:'robot-2',completedQty:4,status:'Done',owner:'Alex',assignedTo:'Alex'}],students:[{id:'a',name:'Alex',email:'alex@test.local',active:true}]});}
test('admin completion and subsystems use good-piece counts, current cards and the selected project',()=>{
 const w=fixture();const summary=subsystemProgress(currentProjectParts(w,'robot-1'));assert.equal(summary[0].total,10);assert.equal(summary[0].finished,1);assert.equal(summary[0].percent,10);
 const html=adminOverview(w,'robot-1',{today:'2026-11-30'});assert.match(html,/1 \/ 14 good pieces made/);assert.match(html,/7<small>%/);assert.match(html,/Subsystem progress/);assert.match(html,/Cards by stage · 4 total/);assert.doesNotMatch(html,/projected finish date:|CAD\/BOM identity/i);
 const unsafe=structuredClone(w);unsafe.parts[0].name='<script>alert(1)</script>';assert.doesNotMatch(adminOverview(unsafe,'robot-1'),/<script>/);
});
test('Gantt distinguishes saved plans, actual work and due-only markers without inventing starts for unscheduled parts',()=>{
 const w=fixture(),t=projectTimeline(w,'robot-1',{today:'2026-11-30'});assert.equal(t.unscheduled,1);assert.equal(t.start,'2026-11-16');assert.equal(t.end,'2027-01-11');assert.equal(t.rows.find(r=>r.part.id==='planned').kind,'planned');const deadline=t.rows.find(r=>r.part.id==='due-only');assert.equal(deadline.kind,'deadline');assert.equal(deadline.start,'');assert.equal(deadline.width,0);assert.equal(t.rows.find(r=>r.part.id==='actual').start,'2026-11-28');assert.ok(t.rows.every(r=>r.left>=0&&r.left<=100&&r.width>=0));
 w.parts[0].plannedStart='2027-05-01';w.parts[0].due='2027-05-03';assert.equal(projectTimeline(w,'robot-1',{today:'2026-11-30'}).outside,1);assert.ok(projectTimeline(w,'robot-1',{today:'2026-11-30',allDates:true}).rows.some(r=>r.part.id==='planned'));
});
test('timeline orders unfinished work by due date, places undated work last in each group, and moves Done below all unfinished work',()=>{
 const w=fixture(),base=w.parts[0];
 w.parts.push({...base,id:'done-early',status:'Done',due:'2026-11-30'},{...base,id:'done-later',status:'Done',due:'2026-12-05'},{...base,id:'done-no-due',status:'Done',due:''},{...base,id:'same-due',due:'2026-12-04'},{...base,id:'future',plannedStart:'2027-05-01',due:'2027-05-03'},{...base,id:'historical',revisionArchived:true,due:'2026-12-01'});
 const original=structuredClone(w),ids=options=>projectTimeline(w,'robot-1',{today:'2026-11-30',...options}).rows.map(r=>r.part.id);
 assert.deepEqual(ids(),['due-only','same-due','planned','actual','done-early','done-later','done-no-due']);
 assert.deepEqual(ids({allDates:true}),['due-only','same-due','planned','future','actual','done-early','done-later','done-no-due']);
 assert.deepEqual(w,original);
 w.parts.find(p=>p.id==='due-only').status='Done';
 assert.deepEqual(ids(),['same-due','planned','actual','done-early','due-only','done-later','done-no-due']);
 const html=adminOverview(w,'robot-1',{today:'2026-11-30'});assert.ok(html.indexOf('data-task="actual"')<html.indexOf('data-task="due-only"'));
});
test('project scrap totals retain historical and removed cards without double-counting restored records or other projects',()=>{
 const w=fixture();w.parts[0].scrapQty=2;w.parts[1].scrapQty=3;w.parts[4].scrapQty=100;
 w.parts.push({...w.parts[0],id:'historical',revisionArchived:true,scrapQty:4});
 w.recordTombstones=[{kind:'parts',record:{...w.parts[0],id:'removed',scrapQty:1}},{kind:'parts',record:{...w.parts[0],id:'removed',scrapQty:5}},{kind:'parts',record:{...w.parts[0],scrapQty:99}}];
 w.parts[0].scrapEvents=[{id:'report',by:'alex@test',at:'2026-12-01T12:00:00Z',reason:'Wrong size'}];
 assert.equal(scrapTotal(w,'robot-1'),14);assert.equal(scrapTotal(w,'robot-2'),100);
 let html=adminOverview(w,'robot-1');assert.match(html,/<strong>14<\/strong><span>Scrapped pieces<\/span>/);assert.match(html,/<strong>1<\/strong><span>Scrap reports to review<\/span>/);
 w.parts[0].scrapEvents[0].acknowledgedAt='2026-12-01T13:00:00Z';html=adminOverview(w,'robot-1');assert.match(html,/<strong>14<\/strong><span>Scrapped pieces<\/span>/);assert.match(html,/<strong>0<\/strong><span>Scrap reports to review<\/span>/);
});
test('Needs attention keeps every review action across projects, counts reports, and removes resolved items',()=>{
 const w=fixture(),base={...w.parts[0],due:'',plannedStart:'',completedQty:0};
 w.parts=Array.from({length:10},(_,i)=>({...base,id:'review-'+i,name:'Review <'+i+'>',projectId:i===9?'robot-2':'robot-1',due:i===0?'2026-11-01':'',blocked:i===2}));
 for(const p of w.parts)p.moveRequest={id:'request-'+p.id,from:'Not Started',to:'Cutting',worker:'Alex',requestedAt:'2026-11-30T12:00:00Z',snapshot:moveSnapshot(p)};
 w.parts[1].material='Changed since request';
 w.parts[9].scrapEvents=Array.from({length:10},(_,i)=>({id:'report-'+i,by:'alex@test',worker:'Alex',at:'2026-11-30T12:00:00Z',reason:'Wrong <size>'}));
 let html=adminOverview(w,'robot-1',{today:'2026-11-30'}),pane=html.slice(html.indexOf('<section class="overview-attention">'));
 assert.match(pane,/Needs attention <span class="count-badge">22<\/span>/);
 for(let i=0;i<10;i++){
  assert.match(pane,new RegExp('data-review-move="review-'+i+'" data-decision="approve"'));
  assert.match(pane,new RegExp('data-review-move="review-'+i+'" data-decision="return"'));
  assert.match(pane,new RegExp('data-scrap-event="report-'+i+'"'));
 }
 assert.match(pane,/Part changed\. Return for a fresh check/);
 assert.match(pane,/Review &lt;0&gt;|Wrong &lt;size&gt;/);assert.doesNotMatch(pane,/<size>|<h2>Stage move requests|<h2>Scrap notifications|admin-section move-review-queue/);
 delete w.parts[0].moveRequest;w.parts[9].scrapEvents[0].acknowledgedAt='2026-11-30T13:00:00Z';
 pane=adminOverview(w,'robot-1',{today:'2026-11-30'}).split('<section class="overview-attention">')[1];
 assert.match(pane,/count-badge">20<\/span>/);assert.doesNotMatch(pane,/data-review-move="review-0"|data-scrap-event="report-0"/);
 w.parts.forEach(p=>{delete p.moveRequest;delete p.scrapEvents;p.due='';p.blocked=false;});
 assert.match(adminOverview(w,'robot-1',{today:'2026-11-30'}),/No items need attention/);
});

test('planning dates reject impossible or backwards plans, survive shared saves and remain admin-only',async()=>{
 const w=fixture();for(const patch of [{plannedStart:'2026-02-30'},{plannedStart:'2026-12-09',due:'2026-12-08'},{plannedStart:42}])assert.equal(validWorkspace({...w,parts:[{...w.parts[0],...patch}]}),false);
 const env={STORE:memoryStore(),ADMIN_EMAILS:'admin@test.local'},request=(workspace,revision,email)=>new Request('https://app.test/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json','oai-authenticated-user-id':email,'oai-authenticated-user-email':email},body:JSON.stringify({workspace,baseRevision:revision})});
 let response=await workspaceApi(request(w,0,'admin@test.local'),env);assert.equal(response.status,200,await response.clone().text());let data=await response.json();data.workspace.projects[0].deadline='2026-12-22';data.workspace.parts[0].plannedStart='2026-11-30';
 assert.equal((await workspaceApi(request(data.workspace,data.revision,'alex@test.local'),env)).status,403);response=await workspaceApi(request(data.workspace,data.revision,'admin@test.local'),env);assert.equal(response.status,200);data=await response.json();assert.equal(data.workspace.projects[0].deadline,'2026-12-22');assert.equal(data.workspace.parts[0].plannedStart,'2026-11-30');
});
test('theme starts in light mode, restores a saved dark preference and tolerates unavailable browser storage',async()=>{
 const script=await readFile(new URL('../src/theme-init.js',import.meta.url),'utf8');for(const [value,expected] of [[null,'light'],['dark','dark'],['light','light'],['unexpected','light']]){const document={documentElement:{dataset:{}}};vm.runInNewContext(script,{document,localStorage:{getItem:()=>value}});assert.equal(document.documentElement.dataset.theme,expected);}
 const document={documentElement:{dataset:{}}};vm.runInNewContext(script,{document,localStorage:{getItem:()=>{throw Error('Storage disabled');}}});assert.equal(document.documentElement.dataset.theme,'light');
});
