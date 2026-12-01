import {readinessIssues} from './manufacturing.js';

export const MACHINE_PROCESSES=['CNC Router','CNC Mill','CNC Lathe','Mill','Lathe','Laser','Big Laser'];
export const DEFAULT_MACHINES=Object.freeze([
 ...[['router','CNC Router',1],['cnc-mill','CNC Mill',1],['cnc-lathe','CNC Lathe',1],['mill','Mill',3],['lathe','Lathe',3],['laser','Laser',2],['big-laser','Big Laser',1]].flatMap(([id,process,count])=>Array.from({length:count},(_,i)=>({id:id+'-'+(i+1),name:(['Mill','Lathe'].includes(process)?'Manual '+process:process)+(count>1?' '+(i+1):''),process,active:true})))
]);
export const machinesFor=w=>w.machines??DEFAULT_MACHINES;
export const machineProcess=value=>MACHINE_PROCESSES.find(p=>p.toLowerCase()===String(value||'').trim().toLowerCase())||'';
export function stockThicknessKey(value){
 const match=String(value||'').trim().toLowerCase().match(/^(?:(\d+)\s+)?(\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*(\d+))?\s*(mm|millimeters?|in|inches?|inch|")$/);
 if(!match)return null;
 const amount=Number(match[1]||0)+Number(match[2])/(match[3]?Number(match[3]):1),mm=amount*(/^mm|^millimeter/.test(match[4])?1:25.4);
 return Number.isFinite(mm)&&mm>0&&mm<=10000?Math.round(mm*1e6):null;
}
const machineMaterial=p=>String(p.material||'').trim().replace(/\s+/g,' ').toLowerCase();
export function machineBatchFor(w,p){return (w.machineBatches||[]).find(b=>!b.cancelledAt&&b.partIds.includes(p.id));}
export const machinePartOccupied=p=>p.status==='Cutting'||p.moveRequest?.to==='Cutting';
export function machineState(w){
 const machines=machinesFor(w),slots=machines.map(machine=>({machine,jobs:[]}));
 const jobs=new Map();
 for(const p of w.parts.filter(machinePartOccupied)){
  const process=machineProcess(p.process);if(!process)continue;
  const batch=machineBatchFor(w,p),key=batch?'batch:'+batch.id:p.machineRunId?'split:'+p.machineRunId:'part:'+p.id;
  if(!jobs.has(key))jobs.set(key,{key,process,batch,parts:[],operatorId:batch?.operatorId||'',machineId:p.machineId||''});
  const job=jobs.get(key);job.parts.push(p);if(!job.machineId&&p.machineId)job.machineId=p.machineId;
 }
 for(const job of jobs.values()){
  let slot=slots.find(s=>s.machine.id===job.machineId);
  if(!slot)slot=slots.find(s=>s.machine.active&&s.machine.process===job.process&&!s.jobs.length)||slots.find(s=>s.machine.process===job.process);
  if(slot){slot.jobs.push(job);job.machineId=slot.machine.id;}else job.unavailable=true;
 }
 return {slots,jobs:[...jobs.values()]};
}
export function machineAvailability(w,p,reserved=new Set()){
 const process=machineProcess(p.process);if(!process||p.status!=='Not Started')return {available:true,machineId:p.machineId||'',message:''};
 const state=machineState(w),batch=machineBatchFor(w,p),active=batch?state.jobs.find(j=>j.batch?.id===batch.id):p.machineRunId?state.jobs.find(j=>j.key==='split:'+p.machineRunId):null;
 if(active)return {available:true,machineId:active.machineId,message:'Part of the current batch'};
 const candidates=state.slots.filter(s=>s.machine.process===process&&s.machine.active),free=candidates.find(s=>!s.jobs.length&&!reserved.has(s.machine.id));
 return free?{available:true,machineId:free.machine.id,message:free.machine.name+' available'}:{available:false,machineId:'',message:candidates.length?process+' in use. Work on another task.':'No '+process+' is available. Ask a lead.'};
}
export function machineWaitingReason(w,p,studentId=''){
 const batch=machineBatchFor(w,p);
 if(p.status==='Not Started'&&batch&&batch.operatorId!==studentId)return 'Queued in '+batch.name+' · '+(w.students.find(s=>s.id===batch.operatorId)?.name||'batch operator')+' will cut it';
 return machineAvailability(w,p).available?'':machineAvailability(w,p).message;
}
export function machineQueue(w,process){
 const active=new Set(w.projects.filter(p=>!p.archived).map(p=>p.id)),rows=new Map();
 for(const p of w.parts.filter(p=>active.has(p.projectId)&&!p.revisionArchived&&!p.sourceMissing&&p.status==='Not Started'&&!p.moveRequest&&machineProcess(p.process)===process&&!readinessIssues(p).length)){
  const batch=machineBatchFor(w,p),key=batch?'batch:'+batch.id:'part:'+p.id;
  if(!rows.has(key))rows.set(key,{key,batch,parts:[],priority:2,due:'9999',createdAt:batch?.createdAt||''});
  const row=rows.get(key);row.parts.push(p);row.priority=Math.min(row.priority,{High:0,Normal:1,Low:2}[p.priority]??1);row.due=[row.due,p.due||'9999'].sort()[0];
 }
 return [...rows.values()].sort((a,b)=>a.priority-b.priority||a.due.localeCompare(b.due)||a.createdAt.localeCompare(b.createdAt)||a.key.localeCompare(b.key));
}
export function validMachineData(w){
 const machines=w.machines,batches=w.machineBatches;
 if(machines!==undefined&&(!Array.isArray(machines)||machines.length>100||new Set(machines.map(m=>m?.id)).size!==machines.length||!machines.every(m=>m&&typeof m.id==='string'&&/^[\w-]{1,100}$/.test(m.id)&&typeof m.name==='string'&&m.name.trim()&&m.name.length<=100&&MACHINE_PROCESSES.includes(m.process)&&typeof m.active==='boolean')))return false;
 if(w.parts.some(p=>p&&(p.stockThickness!==undefined&&(typeof p.stockThickness!=='string'||p.stockThickness.length>100||p.stockThickness&&!stockThicknessKey(p.stockThickness))||p.machineId!==undefined&&(typeof p.machineId!=='string'||p.machineId.length>100)||p.machineRunId!==undefined&&(typeof p.machineRunId!=='string'||p.machineRunId.length>200))))return false;
 if(batches===undefined)return true;
 return Array.isArray(batches)&&batches.length<=5000&&new Set(batches.map(b=>b?.id)).size===batches.length&&batches.every(b=>b&&typeof b.id==='string'&&b.id.length<=100&&typeof b.name==='string'&&b.name.trim()&&b.name.length<=100&&MACHINE_PROCESSES.includes(b.process)&&typeof b.material==='string'&&b.material.trim()&&stockThicknessKey(b.stockThickness)&&typeof b.operatorId==='string'&&w.students?.some(s=>s.id===b.operatorId)&&Array.isArray(b.partIds)&&b.partIds.length>0&&b.partIds.length<=50&&new Set(b.partIds).size===b.partIds.length&&b.partIds.every(id=>typeof id==='string'&&id.length<=500)&&typeof b.createdBy==='string'&&Number.isFinite(Date.parse(b.createdAt))&&(b.cancelledAt===undefined||Number.isFinite(Date.parse(b.cancelledAt))));
}
export function batchPartsFor(w,batch,to){
 return w.parts.filter(p=>batch.partIds.includes(p.id)&&!p.moveRequest&&p.status===(to==='Cutting'?'Not Started':'Cutting'));
}
export function checkBatchPart(w,batch,p,requireReady=true){
 const project=w.projects.find(project=>project.id===p.projectId);
 if(!project||project.archived||p.revisionArchived||p.sourceMissing||machineProcess(p.process)!==batch.process||machineMaterial(p)!==machineMaterial(batch)||stockThicknessKey(p.stockThickness)!==stockThicknessKey(batch.stockThickness)||requireReady&&readinessIssues(p).length)throw Error('Batch parts changed or are not ready. Check material, thickness, process and readiness.');
}
export function reserveMachineClaims(previous,next){
 // A batch cannot acquire a machine after its material, thickness or operator changed.
 for(const p of next.parts.filter(machinePartOccupied)){
  const old=previous.parts.find(x=>x.id===p.id),batch=machineBatchFor(next,p);
  if(old&&machinePartOccupied(old)&&(old.machineId||'')!==(p.machineId||''))throw Error('Machine reservations are managed by the shared queue.');
  if(batch){checkBatchPart(next,batch,p,!old||!machinePartOccupied(old));const operator=next.students.find(s=>s.id===batch.operatorId)?.name,worker=p.status==='Cutting'?(p.assignedTo||p.owner):p.moveRequest?.worker;if(worker!==operator)throw Error('The machine batch must have one operator.');}
  if(old&&machinePartOccupied(old)&&p.status==='Cutting'&&old.status==='Cutting'&&(machineProcess(old.process)!==machineProcess(p.process)||machineMaterial(old)!==machineMaterial(p)||stockThicknessKey(old.stockThickness)!==stockThicknessKey(p.stockThickness)||old.machineId&&old.machineId!==p.machineId))throw Error('Stop the current machine job before changing its material, thickness, process or machine.');
 }
 let result={...next,parts:next.parts.map(p=>({...p,...(machinePartOccupied(p)&&!previous.parts.some(old=>old.id===p.id&&machinePartOccupied(old))?{machineId:''}:{})}))};
 for(const p of result.parts.filter(machinePartOccupied)){
  const old=previous.parts.find(x=>x.id===p.id),process=machineProcess(p.process);if(!process||old&&machinePartOccupied(old))continue;
  // Exclude this new claim, while keeping all already assigned reservations.
  const without={...result,parts:result.parts.filter(x=>x.id!==p.id&&(previous.parts.some(old=>old.id===x.id&&machinePartOccupied(old))||x.machineId))};
  const info=machineAvailability(without,{...p,status:'Not Started'});
  if(!info.available)throw Error(info.message);
  p.machineId=info.machineId;
 }
 const state=machineState(result);
 for(const job of state.jobs){
  const entrants=job.parts.filter(p=>!previous.parts.some(old=>old.id===p.id&&machinePartOccupied(old)));
  if(!entrants.length)continue;
  const slot=state.slots.find(s=>s.machine.id===job.machineId);
  if(!slot?.machine.active||slot.jobs.length>1)throw Error('That machine is already reserved. Refresh the queue and choose another task.');
 }
 for(const old of machinesFor(previous))if(machineState(previous).slots.find(s=>s.machine.id===old.id)?.jobs.length&&!machinesFor(result).some(m=>m.id===old.id&&m.active&&m.process===old.process))throw Error('Finish or stop the active job before disabling or removing its machine.');
 return result;
}
