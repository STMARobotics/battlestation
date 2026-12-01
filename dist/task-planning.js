import {readinessIssues} from './manufacturing.js';
import {machineBatchFor,machineAvailability,machineWaitingReason} from './machines.js';
export function taskOrder(a,b){return ({Finishing:0,Cutting:1,'Not Started':2}[a.status]??3)-({Finishing:0,Cutting:1,'Not Started':2}[b.status]??3)||({High:0,Normal:1,Low:2}[a.priority]??1)-({High:0,Normal:1,Low:2}[b.priority]??1)||(a.due||'9999').localeCompare(b.due||'9999')||a.id.localeCompare(b.id);}
export function studentWorkPlan(workspace,student,{projectId='',reserved=new Set(),offered=new Set()}={}){
 const active=new Set(workspace.projects.filter(p=>!p.archived&&(!projectId||p.id===projectId)).map(p=>p.id));
 const parts=workspace.parts.filter(p=>active.has(p.projectId)&&!p.revisionArchived&&!p.sourceMissing&&p.status!=='Done');
 const assigned=parts.filter(p=>(p.assignedTo||p.owner)===student.name||p.moveRequest?.studentId===student.id||machineBatchFor(workspace,p)?.operatorId===student.id).sort(taskOrder);
 const reason=p=>p.moveRequest?'Awaiting '+p.moveRequest.to+' approval':machineWaitingReason(workspace,p,student.id)||(!machineAvailability(workspace,p,reserved).available?'Machine offered to another present student':'');
 const doable=p=>!p.moveRequest&&!readinessIssues(p).length&&!reason(p);
 const free=parts.filter(p=>!(p.assignedTo||p.owner)&&!machineBatchFor(workspace,p)&&!offered.has(p.id)&&doable(p)).sort(taskOrder);
 const current=assigned.find(doable)||free[0]||assigned.find(p=>p.status==='Not Started'&&!p.blocked&&!p.moveRequest&&readinessIssues(p).length)||assigned[0]||null;
 return {current,assigned,waiting:assigned.filter(p=>!!reason(p)),reason:current?reason(current):'',alternative:!!current&&!assigned.some(p=>p.id===current.id),free};
}
