import {prototypeValue,validPrototypes,prototypeMemberAssignment} from './prototypes-model.js';
import {confirmAction} from './dialogs.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const typeLabel={float:'Decimal',int:'Whole number',string:'Text'};

export function prototypeCards(prototypes,students,isAdmin=false){
 return prototypes.map(p=>`<article class="prototype-card" aria-labelledby="prototype-${esc(p.id)}">
  <div class="prototype-card-heading"><h2 id="prototype-${esc(p.id)}">${esc(p.name)}</h2>${isAdmin?`<button class="secondary prototype-edit" data-edit-prototype="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">Edit</button>`:''}</div>
  <div class="prototype-status"><h3>Status</h3><p>${p.status?esc(p.status):'<span class="prototype-unset">No status yet</span>'}</p></div>
  <div class="prototype-members"><h3>Members</h3><div class="prototype-member-list">${p.members.length?p.members.map(id=>`<span class="prototype-member">${esc(students.find(s=>s.id===id)?.name||'Former member')}</span>`).join(''):'<span class="prototype-unset">No members assigned</span>'}</div></div>
  ${p.fields.length?`<dl class="prototype-data">${p.fields.map(f=>`<div><dt>${esc(f.label)}</dt><dd class="${f.value===null||f.value===''?'prototype-unset':''}">${f.value===null||f.value===''?'Not measured':esc(f.value)}${f.unit&&f.value!==null&&f.value!==''?` <span class="prototype-unit">${esc(f.unit)}</span>`:''}</dd></div>`).join('')}</dl>`:'<p class="prototype-no-data">No data fields yet</p>'}
 </article>`).join('');
}

function fieldEditor(f){
 return `<fieldset class="prototype-field" data-field-id="${esc(f.id)}"><legend class="sr-only">Data field</legend>
  <label class="prototype-field-label">Label<input data-key="label" required maxlength="100" value="${esc(f.label)}" placeholder="Compression"></label>
  <label>Type<select data-key="type">${Object.entries(typeLabel).map(([type,label])=>`<option value="${type}" ${f.type===type?'selected':''}>${label}</option>`).join('')}</select></label>
  <label>Value<input data-key="value" type="${f.type==='string'?'text':'number'}" ${f.type==='string'?'maxlength="2000"':`step="${f.type==='int'?'1':'any'}"`} value="${esc(f.value)}" placeholder="Not measured"></label>
  <label>Unit <span class="prototype-optional">(optional)</span><input data-key="unit" maxlength="40" value="${esc(f.unit)}" placeholder="inches"></label>
  <button class="icon-button" type="button" data-remove-field aria-label="Remove data field">×</button>
 </fieldset>`;
}

export function initPrototypes({root,dialog,getScope,getWorkspace,canManage,save,toast}){
 const form=dialog.querySelector('form'),fields=form.querySelector('[data-prototype-fields]'),error=form.querySelector('[data-prototype-error]');
 const memberName=form.querySelector('[data-member-name]');
 let editing=null,original=null,busy=false,draftStudents=[],newMembers=[];
 const showError=message=>{error.textContent=message;};
 function renderGrid(){
  const rows=getScope().prototypes,students=getWorkspace().students;
  root.querySelector('[data-prototype-grid]').innerHTML=rows.length?prototypeCards(rows,students,canManage()):`<div class="prototype-empty"><h2>No prototypes yet</h2><p>${canManage()?'Add your first prototype to track the team, measurements, and next steps.':'An admin can add prototypes, assign members, and record measurements here.'}</p></div>`;
 }
 function render(){
  root.innerHTML='<section class="prototypes-view" aria-label="Prototyping"><div class="prototype-grid" data-prototype-grid></div></section>';
  renderGrid();
 }
 function open(id){
  if(!canManage())return;
  const p=getScope().prototypes.find(p=>p.id===id);
  if(id&&!p)return;
  editing=id||null;original=p?JSON.stringify(p):null;form.reset();showError('');
  dialog.querySelector('h2').textContent=p?'Edit prototype':'Add prototype';
  form.elements.name.value=p?.name||'';form.elements.status.value=p?.status||'';
  draftStudents=[...getWorkspace().students];newMembers=[];renderMembers(p?.members||[]);
  fields.innerHTML=(p?.fields||[]).map(fieldEditor).join('');
  form.querySelector('[data-delete-prototype]').hidden=!p;dialog.showModal();
 }
 function selectedMembers(){return [...form.querySelectorAll('[name=member]:checked')].map(el=>el.value);}
 function renderMembers(selected){
  const students=draftStudents.filter(s=>s.active||selected.includes(s.id));
  form.querySelector('[data-prototype-members]').innerHTML=students.length?students.map(s=>`<label class="prototype-member-option"><input name="member" type="checkbox" value="${esc(s.id)}" ${selected.includes(s.id)?'checked':''}><span>${esc(s.name)}${s.active?'':' (inactive)'}</span></label>`).join(''):'<p class="helper">No members yet. Add a name below to assign your first member.</p>';
 }
 function addMember(){
  const selected=selectedMembers(),result=prototypeMemberAssignment(draftStudents,memberName.value);
  if(result.students!==draftStudents)newMembers.push(result.students.at(-1));
  draftStudents=result.students;renderMembers([...new Set([...selected,result.memberId])]);memberName.value='';showError('');
 }
 root.addEventListener('click',e=>{const b=e.target.closest('[data-edit-prototype]');if(b)open(b.dataset.editPrototype);});
 form.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  if(b.hasAttribute('data-close-prototype'))dialog.close();
  if(b.hasAttribute('data-add-member')){try{addMember();memberName.focus();}catch(e){showError(e.message);}return;}
  if(b.hasAttribute('data-add-field')){
   if(fields.children.length>=50){showError('Use up to 50 data fields per prototype.');return;}
   fields.insertAdjacentHTML('beforeend',fieldEditor({id:crypto.randomUUID(),label:'',type:'float',value:null,unit:''}));fields.lastElementChild.querySelector('input').focus();
  }
  if(b.hasAttribute('data-remove-field'))b.closest('[data-field-id]').remove();
 });
 memberName.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!busy)try{addMember();}catch(err){showError(err.message);}}});
 fields.addEventListener('change',e=>{
  if(e.target.dataset.key!=='type')return;
  const row=e.target.closest('[data-field-id]'),value=row.querySelector('[data-key=value]'),text=e.target.value==='string';
  value.type=text?'text':'number';value.step=e.target.value==='int'?'1':'any';if(text)value.maxLength=2000;else value.removeAttribute('maxlength');
 });
 async function commit(next){
  busy=true;const controls=[...form.querySelectorAll('button,input,textarea,select')];controls.forEach(el=>el.disabled=true);
  try{await save(next);dialog.close();toast('Prototype saved');}
  catch(e){showError(e.message);}
  finally{busy=false;controls.forEach(el=>el.disabled=false);}
 }
 function currentRecord(){
  const current=getScope().prototypes.find(p=>p.id===editing);
  if(editing&&JSON.stringify(current)!==original)throw Error('This prototype changed. Close and reopen it before saving.');
  return current;
 }
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!canManage()||busy)return;showError('');
  try{
   const current=currentRecord(),scope=getScope();
   if(memberName.value.trim())addMember();
   let students=getWorkspace().students,members=selectedMembers();
   for(const member of newMembers.filter(s=>members.includes(s.id))){const result=prototypeMemberAssignment(students,member.name);students=result.students;members=members.map(id=>id===member.id?result.memberId:id);}
   const p={...current,id:editing||crypto.randomUUID(),name:form.elements.name.value.trim(),status:form.elements.status.value.trim(),members:[...new Set(members)],fields:[...fields.children].map(row=>{
    const read=key=>row.querySelector(`[data-key=${key}]`).value.trim(),type=read('type');
    try{return {id:row.dataset.fieldId,label:read('label'),type,unit:read('unit'),value:prototypeValue(read('value'),type)};}catch(e){throw Error(`${read('label')||'Data field'}: ${e.message}`);}
   })};
   const next={...scope,students,prototypes:editing?scope.prototypes.map(r=>r.id===editing?p:r):[...scope.prototypes,p]};
   if(!validPrototypes(next))throw Error('Enter a name and unique labels for each data field. Check field values and member assignments.');
   await commit(next);
  }catch(e){showError(e.message);}
 });
 form.querySelector('[data-delete-prototype]').addEventListener('click',async()=>{
  if(!canManage()||busy)return;
  try{currentRecord();if(!await confirmAction('Remove this prototype? It can be recovered from Admin activity and recovery.'))return;currentRecord();await commit({...getScope(),prototypes:getScope().prototypes.filter(p=>p.id!==editing)});}catch(e){showError(e.message);}
 });
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 return {render,open};
}
