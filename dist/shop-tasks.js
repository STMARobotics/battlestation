import {STATUSES} from './model.js';
import {readinessIssues} from './manufacturing.js';
import {studentWorkPlan} from './task-planning.js';
import {machineAvailability,machineBatchFor} from './machines.js';

export function shopTasks(workspace,presentIds,projectId=''){
 const active=new Set(workspace.projects.filter(p=>!p.archived&&(!projectId||p.id===projectId)).map(p=>p.id));
 const parts=workspace.parts.filter(p=>active.has(p.projectId)&&!p.revisionArchived&&!p.sourceMissing&&p.status!=='Done');
 const rank=p=>(p.moveRequest?0:p.status!=='Not Started'?1:readinessIssues(p).length?3:2);
 const order=(a,b)=>rank(a)-rank(b)||({High:0,Normal:1,Low:2}[a.priority]??1)-({High:0,Normal:1,Low:2}[b.priority]??1)||(a.due||'9999').localeCompare(b.due||'9999')||a.id.localeCompare(b.id);
 const pool=parts.filter(p=>!(p.assignedTo||p.owner)&&!p.moveRequest&&p.status==='Not Started'&&!readinessIssues(p).length).sort(order);
 const students=workspace.students.filter(s=>s.active&&presentIds.includes(s.id)).sort((a,b)=>a.name.localeCompare(b.name));
 const reserved=new Set(),offered=new Set(),rows=students.map(student=>{
  const plan=studentWorkPlan(workspace,student,{projectId,reserved,offered}),p=plan.current;
  if(p){offered.add(p.id);if(p.status==='Not Started'&&!plan.reason&&!readinessIssues(p).length){const info=machineAvailability(workspace,p,reserved);if(info.machineId)reserved.add(info.machineId);}}
  return {student,...plan,next:plan.assigned.find(next=>next.id!==p?.id&&!next.moveRequest&&!readinessIssues(next).length&&!machineBatchFor(workspace,next))||null};
 });
 for(const row of rows.filter(r=>r.current&&!r.next&&!r.current.moveRequest)){row.next=pool.find(p=>!offered.has(p.id)&&!machineBatchFor(workspace,p))||null;if(row.next)offered.add(row.next.id);}
 return {rows,readyJobs:new Set(parts.filter(p=>!p.moveRequest&&p.status==='Not Started'&&!readinessIssues(p).length&&machineAvailability(workspace,p).available).map(p=>machineBatchFor(workspace,p)?.id||p.id)).size};
}
export function shopNext(part){return STATUSES[STATUSES.indexOf(part.status)+1]||'';}
