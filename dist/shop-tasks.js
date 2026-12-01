import {STATUSES} from './model.js';
import {readinessIssues} from './manufacturing.js';

export function shopTasks(workspace,presentIds,projectId=''){
 const active=new Set(workspace.projects.filter(p=>!p.archived&&(!projectId||p.id===projectId)).map(p=>p.id));
 const parts=workspace.parts.filter(p=>active.has(p.projectId)&&!p.revisionArchived&&!p.sourceMissing&&p.status!=='Done');
 const rank=p=>(p.moveRequest?0:p.status!=='Not Started'?1:readinessIssues(p).length?3:2);
 const order=(a,b)=>rank(a)-rank(b)||({High:0,Normal:1,Low:2}[a.priority]??1)-({High:0,Normal:1,Low:2}[b.priority]??1)||(a.due||'9999').localeCompare(b.due||'9999')||a.id.localeCompare(b.id);
 const pool=parts.filter(p=>!(p.assignedTo||p.owner)&&!p.moveRequest&&p.status==='Not Started'&&!readinessIssues(p).length).sort(order);
 const students=workspace.students.filter(s=>s.active&&presentIds.includes(s.id)).sort((a,b)=>a.name.localeCompare(b.name));
 const rows=students.map(student=>{const assigned=parts.filter(p=>p.moveRequest?.studentId===student.id||(p.assignedTo||p.owner)===student.name).sort(order);return {student,current:assigned[0]||null,next:assigned[1]||null};});
 // Offer each free job once, starting with students who have no assigned work.
 for(const row of rows.filter(r=>!r.current))row.current=pool.shift()||null;
 for(const row of rows.filter(r=>r.current&&!r.next&&!r.current.moveRequest))row.next=pool.shift()||null;
 return {rows,readyJobs:parts.filter(p=>!p.moveRequest&&p.status==='Not Started'&&!readinessIssues(p).length).length};
}
export function shopNext(part){return STATUSES[STATUSES.indexOf(part.status)+1]||'';}
