import {machineProcess,machineBatchFor,machinePartOccupied,stockThicknessKey,checkBatchPart,batchPartsFor} from '../../ui/src/machines.js';
import {stageRequestChange,linkedStudent,moveSnapshot} from '../../ui/src/stage-requests.js';
const machineActionError=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export function machineBatchAction(workspace,body,who,action,stationOperatorId=''){
 let batch=(workspace.machineBatches||[]).find(b=>b.id===body.batchId&&!b.cancelledAt);
 const student=who.isAdmin?workspace.students.find(s=>s.id===body.operatorId&&s.active):linkedStudent(workspace,who);
 if(action==='create'){
  if(!student)machineActionError('Link your account to an active student before making a batch.',403);
  const ids=body.partIds;
  if(!Array.isArray(ids)||!ids.length||ids.length>50||new Set(ids).size!==ids.length)machineActionError('Choose between 1 and 50 different part cards.');
  const parts=ids.map(id=>workspace.parts.find(p=>p.id===id));if(parts.some(p=>!p))machineActionError('A selected part is no longer available.');
  const first=parts[0];if(!stockThicknessKey(first.stockThickness))machineActionError('Ask an admin to set the stock thickness on these parts first.');
  batch={id:crypto.randomUUID(),name:String(body.name||'').trim().slice(0,100)||first.process+' batch',process:machineProcess(first.process),material:first.material,stockThickness:first.stockThickness,operatorId:student.id,partIds:ids,createdBy:who.email,createdAt:new Date().toISOString()};
  if(!batch.process)machineActionError('Choose a process with a configured machine.');
  for(const part of parts){if(part.status!=='Not Started'||part.moveRequest||machineBatchFor(workspace,part))machineActionError('Use current, not-started parts that are not already in another batch.');checkBatchPart(workspace,batch,part);}
  return {...workspace,machineBatches:[...(workspace.machineBatches||[]),batch]};
 }
 if(!batch)machineActionError('This batch is no longer available.',404);
 const operator=workspace.students.find(s=>s.id===batch.operatorId&&s.active);
 const stationMove=action==='move'&&stationOperatorId===batch.operatorId;
 if(!who.isAdmin&&!stationMove&&linkedStudent(workspace,who)?.id!==batch.operatorId)machineActionError('Only the batch operator or an admin can change this batch.',403);
 if(action==='cancel'){
  if(workspace.parts.some(p=>batch.partIds.includes(p.id)&&machinePartOccupied(p)))machineActionError('Review or finish the batch’s machine work before cancelling it.');
  return {...workspace,machineBatches:workspace.machineBatches.map(b=>b.id===batch.id?{...b,cancelledAt:new Date().toISOString(),cancelledBy:who.email}:b)};
 }
 if(!operator)machineActionError('The batch operator is no longer active. Ask an admin to cancel this batch.');
 if(!['Cutting','Finishing'].includes(body.to))machineActionError('Request Cutting or Finishing for a machine batch.');
 const parts=batchPartsFor(workspace,batch,body.to);if(!parts.length)machineActionError('No parts in this batch are ready for that move.',409);
 let next=workspace;
 for(const part of parts){checkBatchPart(workspace,batch,part);if(body.snapshots?.[part.id]!==moveSnapshot(part))machineActionError('A batch part changed. Reopen the batch before requesting a move.',409);
  next=stageRequestChange(next,{id:part.id,to:body.to,snapshot:moveSnapshot(part)},who,false,who.isAdmin||stationMove?operator.id:'',batch.id);
 }
 return next;
}
