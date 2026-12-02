import {validDesigns,validDesignCad} from './design-model.js';
import {confirmAction} from './dialogs.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reviewDate=value=>new Date(value+'T12:00:00').toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
const designToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

export function designCards(designs,students,isAdmin=false){
 return designs.map(d=>`<article class="prototype-card design-card" aria-labelledby="design-${esc(d.id)}">
  <div class="prototype-card-heading"><h2 id="design-${esc(d.id)}">${esc(d.name)}</h2>${isAdmin?`<button class="secondary prototype-edit" data-edit-design="${esc(d.id)}" aria-label="Edit ${esc(d.name)}">Edit</button>`:''}</div>
  <div class="design-cad">${d.cad&&validDesignCad(d.cad)?`<a class="secondary design-cad-link" href="${esc(d.cad)}" target="_blank" rel="noopener noreferrer" aria-label="Open CAD for ${esc(d.name)}">Open CAD <span aria-hidden="true">↗</span></a>`:'<span class="prototype-unset">No CAD link yet</span>'}</div>
  <div class="prototype-members"><h3>Responsible member</h3>${d.responsibleId?`<span class="prototype-member">${esc(students.find(s=>s.id===d.responsibleId)?.name||'Former member')}</span>`:'<span class="prototype-unset">Not assigned</span>'}</div>
  <section class="design-review" aria-label="Review notes"><div class="design-review-heading"><h3>Review notes</h3>${d.lastReview?`<span>Last review <time datetime="${esc(d.lastReview)}">${esc(reviewDate(d.lastReview))}</time></span>`:'<span>Not reviewed yet</span>'}</div><p>${d.reviewNotes?esc(d.reviewNotes):'<span class="prototype-unset">No review notes yet</span>'}</p></section>
 </article>`).join('');
}

export function initDesign({root,dialog,getScope,getWorkspace,canManage,save,toast}){
 const form=dialog.querySelector('form'),error=form.querySelector('[data-design-error]');
 let editing=null,original=null,busy=false;
 function render(){
  const rows=getScope().designs;
  root.innerHTML=`<section aria-label="Design"><div class="prototype-grid">${rows.length?designCards(rows,getWorkspace().students,canManage()):`<div class="prototype-empty"><h2>No subsystems yet</h2><p>${canManage()?'Add a subsystem to share its CAD, responsible member, and latest review.':'An admin can add subsystems, assign responsible members, and record design reviews here.'}</p></div>`}</div></section>`;
 }
 function open(id){
  if(!canManage())return;
  const d=getScope().designs.find(d=>d.id===id);if(id&&!d)return;
  editing=id||null;original=d?JSON.stringify(d):null;form.reset();error.textContent='';
  dialog.querySelector('h2').textContent=d?'Edit subsystem':'Add subsystem';
  for(const key of ['name','cad','reviewNotes','lastReview'])form.elements[key].value=d?.[key]||'';
  form.elements.responsibleId.innerHTML='<option value="">Not assigned</option>'+getWorkspace().students.filter(s=>s.active||s.id===d?.responsibleId).map(s=>`<option value="${esc(s.id)}">${esc(s.name)}${s.active?'':' (inactive)'}</option>`).join('');
  form.elements.responsibleId.value=d?.responsibleId||'';
  form.querySelector('[data-delete-design]').hidden=!d;dialog.showModal();
 }
 function currentRecord(){
  const current=getScope().designs.find(d=>d.id===editing);
  if(editing&&JSON.stringify(current)!==original)throw Error('This subsystem changed. Close and reopen it before saving.');
  return current;
 }
 async function commit(next,removed=false){
  busy=true;const controls=[...form.querySelectorAll('button,input,textarea,select')];controls.forEach(el=>el.disabled=true);
  try{await save(next);dialog.close();toast(removed?'Subsystem removed':'Subsystem saved');}
  catch(e){error.textContent=e.message;}
  finally{busy=false;controls.forEach(el=>el.disabled=false);}
 }
 root.addEventListener('click',e=>{const b=e.target.closest('[data-edit-design]');if(b)open(b.dataset.editDesign);});
 form.addEventListener('click',e=>{if(!busy&&e.target.closest('[data-close-design]'))dialog.close();});
 form.elements.reviewNotes.addEventListener('input',()=>{if(form.elements.reviewNotes.value.trim()&&!form.elements.lastReview.value)form.elements.lastReview.value=designToday();});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!canManage()||busy)return;error.textContent='';
  try{
   const current=currentRecord(),scope=getScope(),read=key=>form.elements[key].value.trim();
   const d={...current,id:editing||crypto.randomUUID(),name:read('name'),cad:read('cad'),responsibleId:read('responsibleId'),reviewNotes:read('reviewNotes'),lastReview:read('lastReview')};
   const next={...scope,designs:editing?scope.designs.map(row=>row.id===editing?d:row):[...scope.designs,d]};
   if(!validDesignCad(d.cad))throw Error('Enter an HTTP or HTTPS CAD link without embedded credentials.');
   if(!validDesigns(next))throw Error('Enter a subsystem name, select a roster member, and date the review notes.');
   await commit(next);
  }catch(e){error.textContent=e.message;}
 });
 form.querySelector('[data-delete-design]').addEventListener('click',async()=>{
  if(!canManage()||busy)return;
  try{currentRecord();if(!await confirmAction('Remove this subsystem? It can be recovered from Admin activity and recovery.'))return;currentRecord();await commit({...getScope(),designs:getScope().designs.filter(d=>d.id!==editing)},true);}catch(e){error.textContent=e.message;}
 });
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 return {render,open};
}
