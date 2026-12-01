import {machinesFor,MACHINE_PROCESSES,machineState,machineQueue,machineProcess,machineBatchFor,machinePartOccupied,machineAvailability,stockThicknessKey,batchPartsFor} from './machines.js';
import {readinessIssues} from './manufacturing.js';
import {linkedStudent,moveSnapshot} from './stage-requests.js';
const machineHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function batchMoveButton(w,batch,isAdmin,student,shop=false){
 if(!batch||batch.cancelledAt||!isAdmin&&!shop&&student?.id!==batch.operatorId)return '';
 const cutting=batchPartsFor(w,batch,'Cutting'),finishing=batchPartsFor(w,batch,'Finishing'),parts=finishing.length?finishing:cutting,to=finishing.length?'Finishing':'Cutting';
 if(!parts.length||parts.some(p=>readinessIssues(p).length))return '';
 const info=machineAvailability(w,parts[0]);
 return '<button class="primary" data-machine-move="'+machineHtml(batch.id)+'" data-machine-to="'+to+'" '+(!info.available?'disabled':'')+'>Request '+to.toLowerCase()+' · '+parts.length+' part'+(parts.length===1?'':'s')+'</button>';
}
export function machineQueues(w,{isAdmin=false,identity=null,role='member',shop=false}={}){
 if(role==='viewer')return '';
 const state=machineState(w),student=linkedStudent(w,identity),processes=[...new Set(machinesFor(w).map(m=>m.process))];
 return '<section class="machine-section"><div class="machine-heading"><div><h2>Machine queues</h2><p>One operator per machine. A batch shares one machine.</p></div><button class="primary" data-build-batch>Build a batch</button></div><div class="machine-grid">'+processes.map(process=>{
  const slots=state.slots.filter(s=>s.machine.process===process),queue=machineQueue(w,process),available=slots.filter(s=>s.machine.active&&!s.jobs.length).length;
  return '<article class="machine-card"><header><h3>'+machineHtml(process)+'</h3><span class="machine-availability '+(available?'available':'busy')+'">'+available+' / '+slots.filter(s=>s.machine.active).length+' free</span></header>'+slots.map(({machine,jobs})=>'<div class="machine-slot"><strong>'+machineHtml(machine.name)+'</strong><span>'+(!machine.active?'Out of service':!jobs.length?'Available':jobs.map(job=>{const operator=w.students.find(s=>s.id===job.operatorId)?.name||job.parts[0].moveRequest?.worker||job.parts[0].assignedTo||job.parts[0].owner||'Operator not recorded';return machineHtml(operator)+' · '+machineHtml(job.batch?.name||job.parts[0].name)+' · '+job.parts.length+' card'+(job.parts.length===1?'':'s')+(job.parts.some(p=>p.moveRequest)?' · Awaiting approval':'');}).join('<br>'))+'</span>'+(jobs.length>1?'<strong class="cart-error">Overlapping jobs. Ask an admin to resolve.</strong>':'')+'</div>').join('')+'<details '+(queue.length?'open':'')+'><summary>'+queue.length+' queued job'+(queue.length===1?'':'s')+'</summary>'+queue.slice(0,8).map((job,i)=>'<div class="machine-queue-row"><span class="queue-position">'+(i+1)+'</span><div><strong>'+machineHtml(job.batch?.name||job.parts[0].name)+'</strong><small>'+machineHtml(job.batch?w.students.find(s=>s.id===job.batch.operatorId)?.name:job.parts[0].assignedTo||job.parts[0].owner||'Unassigned')+' · '+job.parts.length+' card'+(job.parts.length===1?'':'s')+(job.batch?' · '+machineHtml(job.batch.stockThickness):'')+'</small>'+(job.batch?batchMoveButton(w,job.batch,isAdmin,student,shop):'<button class="part-name" data-task="'+machineHtml(job.parts[0].id)+'">Open part</button>')+(job.batch&&(isAdmin||student?.id===job.batch.operatorId)&&!w.parts.some(p=>job.batch.partIds.includes(p.id)&&machinePartOccupied(p))?'<button class="secondary" data-cancel-machine-batch="'+machineHtml(job.batch.id)+'">Cancel batch</button>':'')+'</div></div>').join('')+(queue.length>8?'<p>+'+(queue.length-8)+' more jobs</p>':'')+'</details>'+state.jobs.filter(j=>j.process===process&&j.batch).map(j=>batchMoveButton(w,j.batch,isAdmin,student,shop)).join('')+'</article>';
 }).join('')+'</div></section>';
}
export function machineAdminSection(w){
 return '<section class="admin-section"><h2>Shop machines and stock thickness</h2><p>Each row is one physical machine. Disable a machine when it is unavailable. Use Big Laser for the large laser’s parts.</p><button class="secondary" data-bulk-thickness>Set thickness on multiple parts</button><div class="machine-admin-list">'+machinesFor(w).map(m=>'<div class="student-row"><strong>'+machineHtml(m.name)+'<small>'+machineHtml(m.process)+'</small></strong><button class="secondary" data-toggle-machine="'+machineHtml(m.id)+'">'+(m.active?'Take out of service':'Return to service')+'</button></div>').join('')+'</div><form data-add-machine class="project-create"><label>Name<input name="name" required maxlength="100"></label><label>Process<select name="process">'+MACHINE_PROCESSES.map(p=>'<option>'+machineHtml(p)+'</option>').join('')+'</select></label><button class="primary">Add machine</button></form></section>';
}
export function initMachineUi({getContext,save,action,render,toast,isShop}){
 const dialog=document.createElement('dialog');dialog.id='machine-batch-dialog';dialog.className='machine-batch-dialog';document.body.append(dialog);
 let selected=new Set(),bulk=false,busy=false;
 const context=()=>getContext(),eligible=()=>{const w=context().workspace,active=new Set(w.projects.filter(p=>!p.archived).map(p=>p.id));return w.parts.filter(p=>active.has(p.projectId)&&!p.revisionArchived&&!p.sourceMissing&&p.status==='Not Started'&&!p.moveRequest&&!machineBatchFor(w,p));};
 function drawRows(){
  const w=context().workspace,process=dialog.querySelector('[name=process]').value,material=dialog.querySelector('[name=material]').value,thickness=dialog.querySelector('[name=thickness]').value,term=dialog.querySelector('[name=search]').value.trim().toLowerCase();
  const scope=eligible().filter(p=>(!process||machineProcess(p.process)===process)&&(!material||p.material.trim().toLowerCase()===material)&&(!term||(p.number+' '+p.name).toLowerCase().includes(term)));
  if(!bulk){const select=dialog.querySelector('[name=thickness]'),keys=new Map(scope.filter(p=>stockThicknessKey(p.stockThickness)).map(p=>[String(stockThicknessKey(p.stockThickness)),p.stockThickness]));select.innerHTML='<option value="">Choose thickness</option>'+[...keys].map(([key,label])=>'<option value="'+key+'">'+machineHtml(label)+'</option>').join('');select.value=keys.has(thickness)?thickness:'';}
  const chosen=dialog.querySelector('[name=thickness]').value;
  const rows=scope.filter(p=>bulk||chosen&&String(stockThicknessKey(p.stockThickness))===chosen);
  selected=new Set([...selected].filter(id=>rows.some(p=>p.id===id)));
  dialog.querySelector('[data-batch-rows]').innerHTML=rows.length?rows.map(p=>{const disabled=!bulk&&readinessIssues(p).length>0;return '<label class="batch-part-row"><input type="checkbox" data-batch-part="'+machineHtml(p.id)+'" '+(selected.has(p.id)?'checked ':'')+(disabled?'disabled':'')+'><span><strong>'+machineHtml(p.number)+' · '+machineHtml(p.name)+'</strong><small>'+machineHtml(w.projects.find(x=>x.id===p.projectId)?.name)+' · '+machineHtml(p.assignedTo||p.owner||'Unassigned')+' · '+machineHtml(p.stockThickness||'Thickness not set')+(disabled?' · Needs readiness checks':'')+'</small></span></label>';}).join(''):'<p class="helper">'+(bulk?'No matching not-started parts.':'Choose a material and saved thickness to see matching parts.')+'</p>';
  dialog.querySelector('[data-batch-missing]').textContent=bulk?'':scope.filter(p=>!stockThicknessKey(p.stockThickness)).length+' matching cards need thickness entered by an admin.';
  updateCount();
 }
 function updateCount(){dialog.querySelector('[data-batch-count]').textContent=selected.size+' selected';dialog.querySelector('[type=submit]').disabled=busy||!selected.size||selected.size>50&&!bulk;}
 function open(thicknessMode=false){
  const {workspace:w,isAdmin,identity,role}=context();if(role==='viewer'||thicknessMode&&!isAdmin){toast('Sign in with the required team access.');return;}bulk=thicknessMode;selected=new Set();
  const processes=[...new Set(machinesFor(w).filter(m=>m.active).map(m=>m.process))],materials=[...new Set(eligible().map(p=>p.material.trim().toLowerCase()).filter(Boolean))].sort();
  const me=linkedStudent(w,identity);
  dialog.innerHTML='<form><div class="dialog-heading"><h2>'+ (bulk?'Set stock thickness':'Build a machine batch')+'</h2><button type="button" class="icon-button" data-close-machine aria-label="Close machine batch">×</button></div><p>'+(bulk?'Select parts that use the same stock thickness. Enter inches or millimeters, for example 1/8 in or 3 mm.':'Pick a process, material and thickness, then select part cards. One student operates the batch. Each part’s move still needs admin approval.')+'</p><div class="machine-batch-filters"><label>Process<select name="process">'+(bulk?'<option value="">All processes</option>':'')+processes.map(p=>'<option>'+machineHtml(p)+'</option>').join('')+'</select></label><label>Material<select name="material"><option value="">'+(bulk?'All materials':'Choose material')+'</option>'+materials.map(m=>'<option value="'+machineHtml(m)+'">'+machineHtml(m)+'</option>').join('')+'</select></label><label>Thickness'+(bulk?'<input name="thickness" placeholder="1/8 in or 3 mm" required maxlength="100">':'<select name="thickness" required><option value="">Choose thickness</option></select>')+'</label><label>Search<input name="search" type="search" placeholder="Part number or name"></label></div>'+(bulk?'<label><input name="materialReady" type="checkbox"> I confirm stock is available for these selected parts</label>':isAdmin?'<label>Batch operator<select name="operatorId" required><option value="">Choose student</option>'+w.students.filter(s=>s.active).map(s=>'<option value="'+machineHtml(s.id)+'">'+machineHtml(s.name)+'</option>').join('')+'</select></label>':'<p>Operator: <strong>'+machineHtml(me?.name||'Ask an admin to link your sign-in account')+'</strong></p>')+'<div class="batch-selection-actions"><button type="button" class="secondary" data-select-batch>Select matching parts</button><button type="button" class="secondary" data-clear-batch>Clear</button><strong data-batch-count>0 selected</strong></div><p data-batch-missing class="helper"></p><div data-batch-rows class="batch-parts-list"></div><p class="cart-error" role="status" data-machine-error></p><div class="dialog-actions"><button type="button" class="secondary" data-close-machine>Cancel</button><button class="primary" type="submit" disabled>'+(bulk?'Save thickness':'Queue batch')+'</button></div></form>';
  drawRows();dialog.showModal();
 }
 async function move(batchId,to){
  const w=context().workspace,batch=w.machineBatches?.find(b=>b.id===batchId);if(!batch)return;
  const snapshots=Object.fromEntries(batchPartsFor(w,batch,to).map(p=>[p.id,moveSnapshot(p)]));
  await action('move',{batchId,to,snapshots},isShop());toast('Batch moves requested. An admin approves each part.');
 }
 dialog.addEventListener('change',e=>{if(e.target.dataset.batchPart){if(e.target.checked)selected.add(e.target.dataset.batchPart);else selected.delete(e.target.dataset.batchPart);updateCount();}else if(e.target.matches('[name=process],[name=material]')||!bulk&&e.target.name==='thickness'){selected.clear();drawRows();}});
 dialog.addEventListener('input',e=>{if(e.target.name==='search')drawRows();});
 dialog.addEventListener('click',e=>{if(e.target.closest('[data-close-machine]'))dialog.close();if(e.target.closest('[data-select-batch]')){for(const checkbox of dialog.querySelectorAll('[data-batch-part]:not(:disabled)')){checkbox.checked=true;selected.add(checkbox.dataset.batchPart);}updateCount();}if(e.target.closest('[data-clear-batch]')){selected.clear();drawRows();}});
 dialog.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!selected.size)return;busy=true;updateCount();const form=e.target;
  try{
   const w=context().workspace;
   if(bulk){const thickness=form.elements.thickness.value.trim();if(!stockThicknessKey(thickness))throw Error('Include units, for example 1/8 in or 3 mm.');await save({...w,parts:w.parts.map(p=>selected.has(p.id)?{...p,stockThickness:thickness,readiness:{...p.readiness,materialReady:form.elements.materialReady.checked}}:p)});dialog.close();toast('Thickness saved on '+selected.size+' cards.');}
   else{if(!form.elements.material.value)throw Error('Choose one material for the batch.');const result=await action('create',{partIds:[...selected],operatorId:form.elements.operatorId?.value});dialog.close();const batch=result.workspace.machineBatches.at(-1),p=result.workspace.parts.find(p=>p.id===batch.partIds[0]);if(machineAvailability(result.workspace,p).available){try{await move(batch.id,'Cutting');}catch(error){toast('Batch queued. '+error.message);}}else toast('Batch queued. Work on another available task while the machine is occupied.');}
   render();
  }catch(error){dialog.querySelector('[data-machine-error]').textContent=error.message;}finally{busy=false;updateCount();}
 });
 document.addEventListener('click',async e=>{
  const target=e.target.closest('button');if(!target)return;
  if(target.hasAttribute('data-build-batch')){open();return;}
  if(target.hasAttribute('data-bulk-thickness')){open(true);return;}
  const {workspace:w,isAdmin}=context();
  try{
   if(target.dataset.machineMove){target.disabled=true;await move(target.dataset.machineMove,target.dataset.machineTo);render();}
   if(target.dataset.cancelMachineBatch){target.disabled=true;await action('cancel',{batchId:target.dataset.cancelMachineBatch});toast('Batch cancelled. Part cards and logs are retained.');render();}
   if(target.dataset.toggleMachine&&isAdmin){const machines=machinesFor(w).map(m=>m.id===target.dataset.toggleMachine?{...m,active:!m.active}:m);await save({...w,machines});render();}
  }catch(error){toast(error.message);render();}
 });
 document.addEventListener('submit',async e=>{if(!e.target.matches('[data-add-machine]'))return;e.preventDefault();if(!context().isAdmin)return;const form=e.target,w=context().workspace;try{await save({...w,machines:[...machinesFor(w),{id:crypto.randomUUID(),name:form.elements.name.value.trim(),process:form.elements.process.value,active:true}]});render();}catch(error){toast(error.message);}});
 return {move,open};
}
