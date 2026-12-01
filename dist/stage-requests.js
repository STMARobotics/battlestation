import {STATUSES} from './model.js';
import {demand} from './operations.js';
import {readinessIssues,transitionPart} from './manufacturing.js';
import {machineBatchFor} from './machines.js';

export function linkedStudent(workspace,identity){
 const email=identity?.email?.trim().toLowerCase();
 return email?workspace.students.find(s=>s.active&&s.email?.trim().toLowerCase()===email):undefined;
}
export function studentForMove(workspace,part,identity,shop=false){
 const self=linkedStudent(workspace,identity),assigned=part.assignedTo||part.owner;
 return shop&&assigned?workspace.students.find(s=>s.active&&s.name===assigned):self&&(!assigned||assigned===self.name)?self:undefined;
}
export function moveSnapshot(part){
 const keys=['status','owner','assignedTo','number','name','material','process','cad','revision','instructions','quantity','spareTarget','completedQty','reworkQty','scrapQty','readiness','blocked','revisionNumber','revisionArchived','sourceMissing','projectId'];
 return JSON.stringify([...keys.map(k=>[k,part[k]??null]),...['stockThickness','machineId','machineRunId'].filter(k=>part[k]!==undefined&&part[k]!=='').map(k=>[k,part[k]]),['cadIdentity',part.onshape?.key??null]]);
}
function moveError(message,status=400){throw Object.assign(Error(message),{status});}
export function stageRequestChange(workspace,body,who,review=false,stationStudentId='',trustedBatchId=''){
 const part=workspace.parts.find(p=>p.id===body.id);
 if(!part)moveError('Part not found.',404);
 let updated;
 if(review){
  if(!who.isAdmin)moveError('Only admins can review stage moves.',403);
  const pending=part.moveRequest;
  if(!pending||pending.id!==body.requestId)moveError('This request was already reviewed or changed. Refresh the queue.',409);
  if(!['approve','return'].includes(body.decision))moveError('Choose Approve or Return.');
  const reason=String(body.reason||'').trim().slice(0,1000);
  if(body.decision==='return'&&!reason)moveError('Add a short reason so the student knows what to fix.');
  if(body.decision==='approve'){
   if(part.revisionArchived||moveSnapshot(part)!==pending.snapshot)moveError('This part changed after the request. Return it so the student can check and resubmit.',409);
   const student=workspace.students.find(s=>s.id===pending.studentId&&s.active&&s.name===pending.worker&&(pending.delegated===true||s.email?.toLowerCase()===pending.requestedBy));
   if(!student||workspace.projects.find(p=>p.id===part.projectId)?.archived)moveError('The student or project is no longer active. Return this request.');
   const withCount={...part,completedQty:pending.completedQty};
   updated=transitionPart({...withCount,owner:student.name,assignedTo:student.name},pending.to);
  }else updated={...part};
  delete updated.moveRequest;
  updated.lastMoveReview={id:pending.id,from:pending.from,to:pending.to,worker:pending.worker,decision:body.decision,reason,reviewedBy:who.email,reviewedAt:new Date().toISOString()};
 }else{
  // Only the server's shop route may supply a station student. Browser fields cannot delegate.
  const delegated=!!stationStudentId;
  const student=delegated?workspace.students.find(s=>s.id===stationStudentId&&s.active):linkedStudent(workspace,who);
  if(!student)moveError('Ask an admin to link your sign-in email to an active student.',403);
  if(part.revisionArchived||part.sourceMissing||workspace.projects.find(p=>p.id===part.projectId)?.archived)moveError('Only current parts in active projects can move.');
  if(part.moveRequest)moveError('This part already has a move awaiting approval.',409);
  if(body.snapshot!==moveSnapshot(part))moveError('This part changed. Reopen it before requesting a move.',409);
  if(body.to!==STATUSES[STATUSES.indexOf(part.status)+1])moveError('Request the next stage in order.');
  const assigned=part.assignedTo||part.owner;
  const batch=machineBatchFor(workspace,part),batchClaim=!!trustedBatchId&&batch?.id===trustedBatchId&&batch.operatorId===student.id;
  if(batch&&batch.operatorId!==student.id&&body.to==='Cutting')moveError('This part is queued for its batch operator.',403);
  if(assigned&&assigned!==student.name&&!batchClaim)moveError('This part is assigned to another student. Ask an admin to reassign it.',403);
  const issues=readinessIssues(part);if(issues.length)moveError(issues.join(' '));
  const completedQty=body.to==='Done'?Number(body.completedQty):part.completedQty;
  if(!Number.isSafeInteger(completedQty)||completedQty<part.completedQty||completedQty>demand(part))moveError('Enter a valid number of good pieces.');
  if(body.to==='Done'&&completedQty!==demand(part))moveError('Record all required good pieces before requesting Done.');
  updated={...part,moveRequest:{id:crypto.randomUUID(),from:part.status,to:body.to,worker:student.name,studentId:student.id,requestedBy:who.email,requestedAt:new Date().toISOString(),snapshot:moveSnapshot(part),completedQty,...(delegated&&student.email?.toLowerCase()!==who.email?{delegated:true}:{}),...(stationStudentId?{source:'shop'}:{}),...(batchClaim?{batchId:batch.id}:{})}};
 }
 return {...workspace,parts:workspace.parts.map(p=>p.id===part.id?updated:p)};
}
