import {overdueDays} from './manufacturing.js';
import {STATUSES} from './model.js';
import {partColorDot} from './part-colors.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function studentLabel(name){
 const words=name.trim().split(/\s+/);
 return words.length>1?words[0]+' '+Array.from(words.at(-1))[0]+'.':words[0];
}
function partCard(p,stage,dateLabel,isAdmin,accountStudent,sharedShop){
 const studentMayMove=(sharedShop||accountStudent)&&!p.revisionArchived&&p.status!=='Done'&&(sharedShop||!(p.assignedTo||p.owner)||(p.assignedTo||p.owner)===accountStudent.name);
 const showHandle=isAdmin||studentMayMove,canMove=showHandle&&!p.revisionArchived&&!p.moveRequest;
 const student=p.revisionArchived?'Canceled':p.assignedTo||p.owner||'',late=overdueDays(p)>0;
 const drag=showHandle?'<button type="button" class="part-drag-handle" '+(canMove?'data-drag-handle aria-label="Move '+esc(p.name)+' to another stage" title="Drag to move, or click to choose a stage"':'disabled aria-label="'+(p.moveRequest?'Waiting for admin approval':'Historical part is read only')+'" title="'+(p.moveRequest?'Waiting for admin approval.':'Historical part is read only. Open the popup to view the current version.')+'"')+'><svg viewBox="0 0 12 28" width="12" height="28" aria-hidden="true" focusable="false"><g fill="currentColor">'+[3,10,17,24].map(y=>'<circle cx="3" cy="'+y+'" r="1.7"/><circle cx="9" cy="'+y+'" r="1.7"/>').join('')+'</g></svg></button>':'';
 const menu=canMove?'<details class="card-menu"><summary aria-label="Stage actions for '+esc(p.name)+'">Choose stage</summary><label>Move to<select data-status="'+esc(p.id)+'" aria-label="Stage for '+esc(p.name)+'">'+(isAdmin?STATUSES:[stage,STATUSES[STATUSES.indexOf(stage)+1]].filter(Boolean)).map(s=>'<option '+(s===stage?'selected':'')+'>'+s+'</option>').join('')+'</select></label></details>':'';
 const pendingTo=p.moveRequest?.to||p.pendingMoveTo;
 const due=p.due?'Due '+dateLabel(p.due):'';
 return '<article data-part-id="'+esc(p.id)+'" class="shop-card compact-card '+(showHandle?'has-drag-handle ':'')+(canMove?'is-movable':'')+(p.revisionArchived?' is-archived':'')+' '+(p.blocked?'is-blocked':'')+' '+(late?'is-overdue':'')+'">'+drag+'<div class="compact-card-copy"><div class="compact-card-identity">'+partColorDot(p.color)+'<button class="part-name" data-edit="'+esc(p.id)+'" title="'+esc(p.name)+'">'+esc(p.name)+'</button></div><div class="compact-card-meta"><span class="part-number">'+esc(p.number||'No number')+'</span><span class="card-subsystem">('+esc(p.subsystem||'No subsystem')+')</span></div>'+((p.blocked||late||pendingTo||p.scrapQty)?'<div class="compact-card-flags">'+(pendingTo?'<span class="pending-move-tag">Awaiting '+esc(pendingTo)+' approval</span>':'')+(p.blocked?'<span class="blocked-tag" title="'+esc(p.blockReason||'Blocked')+'">Blocked</span>':'')+(p.scrapQty?'<span class="pending-move-tag">'+p.scrapQty+' scrapped</span>':'')+(late?'<span class="overdue-badge" title="'+esc(due)+'">Overdue</span>':'')+'</div>':'')+'</div><span class="student-badge '+(student?'':'is-unassigned')+'" title="'+esc(student||'Unassigned')+'" aria-label="'+(p.revisionArchived?'Previous version: ':'Assigned student: ')+''+esc(student||'Unassigned')+'">'+esc(student?studentLabel(student):'Unassigned')+'</span>'+menu+'</article>';
}
export function shopBoard(parts,dateLabel,{isAdmin=false,student=null,sharedShop=false}={}){
 return '<div class="shop-board">'+STATUSES.map((stage,index)=>{
  const rows=parts.filter(p=>p.status===stage).sort((a,b)=>Number(b.blocked)-Number(a.blocked)||(a.due||'9999').localeCompare(b.due||'9999'));
  return '<section class="shop-lane lane-'+index+'" data-drop-stage="'+stage+'" aria-label="'+stage+'"><h3><span>'+stage+'</span><span class="lane-count">'+rows.length+'</span></h3><div class="shop-lane-cards">'+(rows.map(p=>partCard(p,stage,dateLabel,isAdmin,student,sharedShop)).join('')||'<p class="lane-empty">No parts</p>')+'</div></section>';
 }).join('')+'</div>';
}
