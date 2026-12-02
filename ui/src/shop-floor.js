import {machineQueues,batchMoveButton} from './machine-ui.js';
import {machineAvailability,machineBatchFor,batchPartsFor} from './machines.js';
import {shopTasks,shopNext} from './shop-tasks.js';
import {presenceClient} from './presence-client.js';
import {readinessIssues} from './manufacturing.js';
import {demand} from './operations.js';
const html=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function initShopFloor({root,getContext,requestMove,openPart,reviewQueue,review,onError}){
 let enabled=false,busy=false;
 const attendance=presenceClient({changed:()=>{if(enabled)render();}});
 function render(){
  const {workspace,isAdmin,identity,role,projectId,machinesOnly}=getContext(),{sample,error}=attendance.state;
  if(role==='viewer') {root.innerHTML='<div class="shop-empty"><h1>Who’s in the shop?</h1><p>Sign in with a team account to see students and their tasks.</p><button class="primary" data-shop-signin>Sign in</button></div>';return;}
  const machines=machineQueues(workspace,{isAdmin,identity,role,shop:true}),queue=isAdmin?reviewQueue():'';
  if(machinesOnly){root.innerHTML=machines+queue;return;}
  if(!sample){root.innerHTML='<div class="shop-title"><div><p class="eyebrow">Team tasks</p><h1>Who’s in the shop?</h1></div><span class="presence-label offline">Attendance unavailable</span></div><section class="shop-empty"><h2>Attendance actions are unavailable</h2><p>'+html(error||'Use My work for account-verified stage requests.')+'</p><button class="secondary" data-attendance-refresh>Retry</button></section>'+machines+queue;return;}
  const plan=shopTasks(workspace,sample.presentStudentIds,projectId);
  const working=plan.rows.filter(r=>r.current&&!r.current.moveRequest&&!readinessIssues(r.current).length&&r.current.status!=='Not Started').length;
  const waiting=workspace.parts.filter(p=>p.moveRequest&&!p.revisionArchived&&sample.presentStudentIds.includes(p.moveRequest.studentId)&&(!projectId||p.projectId===projectId)).length,help=plan.rows.filter(r=>r.current&&readinessIssues(r.current).length).length;
  const job=(p,label)=>p?'<button class="shop-job" style="border-left:6px solid '+(/^#[0-9a-f]{6}$/i.test(p.color)?p.color:'#dce2ed')+';padding-left:14px" data-floor-part="'+html(p.id)+'"><span class="eyebrow">'+label+' · '+html(p.status)+'</span><strong>'+html(p.name)+'</strong><span>'+html(p.number)+'</span><span>'+html([workspace.projects.find(x=>x.id===p.projectId)?.name,p.subsystem,p.process].filter(Boolean).join(' · '))+'</span></button>':'<div class="shop-job"><span class="eyebrow">'+label+'</span><strong>No task waiting</strong><span>Ask a lead for your next job.</span></div>';
  root.innerHTML='<div class="shop-title"><div><p class="eyebrow">Team tasks</p><h1>Shop team</h1></div><span class="presence-label">● Live attendance</span></div><div class="shop-metrics">'+[[plan.rows.length+sample.unlinked.length,'Here'],[working,'Working'],[waiting,'Awaiting approval'],[help,'Need help'],[plan.readyJobs,'Ready jobs']].map(([count,label])=>'<div><strong>'+count+'</strong><span>'+label+'</span></div>').join('')+'</div><div class="student-tasks">'+plan.rows.map(({student,current:p,next,reason})=>{
   const issues=p?readinessIssues(p):[],canAct=role!=='viewer',to=p?shopNext(p):'';
   const batch=p?machineBatchFor(workspace,p):null,available=!reason&&(!p||machineAvailability(workspace,p).available);
   const message=reason|| (p?.moveRequest?'Requested '+p.moveRequest.to+' · awaiting admin':p?.blocked?'Paused · '+(p.blockReason||'Ask a lead'):issues.length?issues.join(' '):p?'Ready for the next step':'Choose a job with a lead');
   return '<article class="student-task'+(issues.length?' needs-help':'')+'"><header><h2>'+html(student.name)+'</h2><span class="presence-dot" aria-label="Checked in"></span></header>'+job(p,'Current')+'<p class="task-state" role="status">'+html(message)+'</p>'+(p&&to&&available&&!issues.length&&!p.moveRequest?'<button class="primary shop-advance" data-floor-advance="'+html(p.id)+'" data-student="'+html(student.id)+'" '+(!canAct||busy?'disabled':'')+'>'+(canAct?'Request '+html(to)+(batch&&['Cutting','Finishing'].includes(to)?' · batch of '+batchPartsFor(workspace,batch,to).length:''):'Student or admin can advance')+'</button>':'<div class="shop-advance task-hold">'+(p?.moveRequest?'Waiting for approval':reason?'Queued for machine':issues.length?'Needs attention':'No active task')+'</div>')+(next?'<div class="shop-next">'+job(next,'Next')+'</div>':'')+'</article>';
  }).join('')+sample.unlinked.map(p=>'<article class="student-task unlinked"><header><h2>'+html(p.name)+'</h2><span class="presence-dot"></span></header><div class="shop-job"><span class="eyebrow">Checked in</span><strong>Attendance link needed</strong><span>Ask an admin to link the approved attendance account.</span></div></article>').join('')+'</div>'+(!plan.rows.length&&!sample.unlinked.length?'<section class="shop-empty"><h2>No students checked in</h2><p>Attendance accounts are not currently connected.</p></section>':'')+machines+queue;
 }
 root.addEventListener('click',async event=>{
  const button=event.target.closest('button');if(!button||busy)return;
  if(button.hasAttribute('data-shop-signin')){document.querySelector('#header-auth-button')?.click();return;}
  if(button.hasAttribute('data-attendance-refresh')){attendance.refresh();return;}
  if(button.dataset.floorPart||button.dataset.task){openPart(button.dataset.floorPart||button.dataset.task);return;}
  if(button.dataset.reviewMove){await review(button);return;}
  if(!button.dataset.floorAdvance)return;
  const {workspace}=getContext(),studentId=button.dataset.student,p=workspace.parts.find(p=>p.id===button.dataset.floorAdvance);
  if(!p||!attendance.state.sample?.presentStudentIds.includes(studentId)){render();return;}
  busy=true;render();
  try{await requestMove(p,studentId,shopNext(p),demand(p));}catch(e){onError(e.message);}finally{busy=false;render();}
 });
 const timer=setInterval(()=>attendance.tick(),1000);
 const visibility=()=>attendance.setActive(enabled&&!document.hidden&&getContext().role!=='viewer'&&!getContext().machinesOnly);
 document.addEventListener('visibilitychange',visibility);window.addEventListener('offline',()=>attendance.setActive(false));window.addEventListener('online',visibility);window.addEventListener('focus',()=>{visibility();attendance.refresh();});window.addEventListener('pagehide',()=>{attendance.setActive(false);clearInterval(timer);},{once:true});
 return {render,setActive(value){enabled=value;visibility();if(enabled)render();}};
}
