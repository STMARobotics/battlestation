import {moveSnapshot,studentForMove} from './stage-requests.js';
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export const pendingScrap=workspace=>workspace.parts.flatMap(part=>(part.scrapEvents||[]).filter(event=>!event.acknowledgedAt).map(event=>({part,event})));
export function scrapTotal(workspace,projectId){
 const records=new Map([...(workspace.recordTombstones||[]).filter(t=>t.kind==='parts').map(t=>t.record),...workspace.parts].map(part=>[part.id,part]));
 return [...records.values()].filter(part=>part.projectId===projectId).reduce((total,part)=>total+(Number.isSafeInteger(part.scrapQty)&&part.scrapQty>0?part.scrapQty:0),0);
}
export function markPartScrap(workspace,body,who,stationStudentId='',at=new Date().toISOString()){
 const part=workspace.parts.find(p=>p.id===body.id);
 if(!part)fail('Part not found.',404);
 if(who.role==='viewer')fail('Sign in with team access to mark scrap.',403);
 if(!who.isAdmin){
  const student=studentForMove(workspace,part,who,!!stationStudentId);
  if(!student||stationStudentId&&student.id!==stationStudentId)fail('You can only scrap your own parts outside shop mode.',403);
 }
 if(part.revisionArchived||part.supersededBy||workspace.projects.find(p=>p.id===part.projectId)?.archived)fail('Only current cards in active projects can be scrapped.');
 if(body.snapshot!==moveSnapshot(part))fail('This part changed. Reopen it before marking scrap.',409);
 if(!Number.isSafeInteger((part.scrapQty||0)+1))fail('The scrap count is too large.');
 if(body.reason!==undefined&&(typeof body.reason!=='string'||body.reason.length>1000))fail('Keep the optional scrap reason to 1,000 characters.');
 const reason=(body.reason||'').trim();
 const completedQty=part.status==='Done'?Math.max(0,part.completedQty-1):part.completedQty;
 const event={id:crypto.randomUUID(),at,by:who.email,worker:part.assignedTo||part.owner||'',from:part.status,quantity:1,completedBefore:part.completedQty,completedAfter:completedQty,...(reason?{reason}:{}),...(part.moveRequest?{cancelledRequest:structuredClone(part.moveRequest)}:{})};
 const updated={...part,scrapQty:(part.scrapQty||0)+1,status:'Not Started',completedQty,reworkQty:Math.max(0,(part.reworkQty||0)-1),assignedTo:part.assignedTo||part.owner||'',owner:'',machineId:'',machineRunId:'',updatedAt:at,scrapEvents:[...(part.scrapEvents||[]),event]};
 if(part.moveRequest)updated.lastMoveReview={id:part.moveRequest.id,from:part.moveRequest.from,to:part.moveRequest.to,worker:part.moveRequest.worker,decision:'cancelled',reason:'Part scrapped and returned to queue',reviewedBy:who.email,reviewedAt:at};
 delete updated.moveRequest;delete updated.shortCloseReason;
 const next={...workspace,parts:workspace.parts.map(p=>p.id===part.id?updated:p)};
 if(workspace.machineBatches)next.machineBatches=workspace.machineBatches.map(batch=>{
  if(batch.cancelledAt||!batch.partIds.includes(part.id))return batch;
  const remaining=batch.partIds.filter(id=>id!==part.id);
  return remaining.length?{...batch,partIds:remaining}:{...batch,cancelledAt:at,cancelledBy:who.email};
 });
 return next;
}
export function acknowledgeScrap(workspace,body,who,at=new Date().toISOString()){
 if(!who.isAdmin)fail('Only admins can acknowledge scrap notifications.',403);
 const part=workspace.parts.find(p=>p.id===body.id),event=part?.scrapEvents?.find(e=>e.id===body.eventId);
 if(!event)fail('This scrap notification is no longer available.',404);
 if(event.acknowledgedAt)return workspace;
 return {...workspace,parts:workspace.parts.map(p=>p.id===part.id?{...p,scrapEvents:p.scrapEvents.map(e=>e.id===event.id?{...e,acknowledgedAt:at,acknowledgedBy:who.email}:e)}:p)};
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function scrapNotifications(workspace){
 const reports=pendingScrap(workspace);
 return '<section class="admin-section move-review-queue"><h2>Scrap notifications <span class="count-badge">'+reports.length+'</span></h2>'+(reports.length?scrapNotificationRows(workspace,reports):'<p>No new scrap reports.</p>')+'</section>';
}

export function scrapNotificationRows(workspace,reports=pendingScrap(workspace)){
 return reports.map(({part,event})=>'<article class="move-review-row"><div><button type="button" class="part-name" data-task="'+esc(part.id)+'">'+esc(part.name)+'</button><p>'+esc(part.number)+' · '+esc(workspace.projects.find(p=>p.id===part.projectId)?.name)+'</p><strong>1 scrapped · Returned to queue</strong>'+(event.reason?'<p>Reason: '+esc(event.reason)+'</p>':'')+'<p>'+esc(event.worker||'Unassigned')+' · Reported by '+esc(event.by)+' · '+esc(new Date(event.at).toLocaleString())+'</p></div><div class="move-review-actions"><button type="button" class="secondary" data-ack-scrap="'+esc(part.id)+'" data-scrap-event="'+esc(event.id)+'">Acknowledge</button></div></article>').join('');
}
