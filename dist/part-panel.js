import {PART_COLOR_PALETTE,partColorDot} from './part-colors.js';
import {STATUSES} from './model.js';
import {operationalKey} from './operations.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const input=(name,label,value,type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="500" ${extra}></label>`;
const select=(name,label,values,value)=>`<label>${label}<select name="${name}">${values.map(v=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(v||'Unassigned')}</option>`).join('')}</select></label>`;
export const PROCESS_OPTIONS=Object.freeze(['Mill','CNC Mill','Lathe','CNC Lathe','CNC Router','Laser','Other']);
export function processField(value='',label='Process'){
 const selected=PROCESS_OPTIONS.find(option=>option.toLowerCase()===String(value).trim().toLowerCase())||value;
 return `<label>${esc(label)}<select name="process" aria-label="${esc(label)}"><option value="" ${!selected?'selected':''}>Choose process</option>${PROCESS_OPTIONS.map(option=>`<option value="${option}" ${option===selected?'selected':''}>${option}</option>`).join('')}${selected&&!PROCESS_OPTIONS.includes(selected)?`<option value="${esc(selected)}" selected>Current: ${esc(selected)}</option>`:''}</select></label>`;
}
export function partDetailsFields(part,students,canManage=false){
 if(!canManage)return `<div class="part-overview"><p>${partColorDot(part.color)}${esc(part.number||'No part number')} · ${esc(part.status)}</p><p>${esc(part.subsystem||'No subsystem')} · ${esc(part.assignedTo||part.owner||'Unassigned')}</p><p>${esc(part.material||'Material not set')} · ${esc(part.process||'Process not set')}</p></div>`;
 const assigned=part.assignedTo||'',names=[...new Set([...students.filter(s=>s.active).map(s=>s.name),...(assigned?[assigned]:[])])].sort();
 return '<section class="part-details-section"><div class="form-grid">'+
 `<label class="full">Part name<input name="name" value="${esc(part.name)}" maxlength="500" required></label>`+
 input('number','Part number',part.number)+input('subsystem','Subsystem',part.subsystem)+
 input('material','Material',part.material)+processField(part.process)+
 select('assignedTo','Assigned student',['',...names],assigned)+select('status','Stage',STATUSES,part.status)+
 input('due','Due date',part.due,'date')+`<label>Color<select name="color"><option value="">Not specified</option>${PART_COLOR_PALETTE.map(c=>`<option value="${c.value}" ${c.value===part.color?'selected':''}>${c.label}</option>`).join('')}</select></label>`+
 '</div><details class="part-more-details"><summary>More part details</summary><div class="form-grid">'+
 input('quantity','Required quantity',part.quantity,'number','min="1" step="1" required')+
 input('completedQty','Parts made',part.completedQty??(part.status==='Done'?part.quantity:0),'number','min="0" step="1" required')+
 select('priority','Priority',['Low','Normal','High'],part.priority)+
 input('cad','Drawing / CAD link',part.cad,'url')+'</div></details></section>';
}
export function readPartDetails(form,part,students,parts=[]){
 const patch={};
 for(const key of ['name','number','subsystem','material','process','assignedTo','due','color','quantity','completedQty','priority','cad']){
  if(!form.elements[key])continue;
  const value=form.elements[key].value.trim();patch[key]=['quantity','completedQty'].includes(key)?Number(value):value;
 }
 if(patch.assignedTo&&!students.some(s=>s.active&&s.name===patch.assignedTo))throw Error('Choose an active student for the assignment.');
 if(patch.assignedTo!==part.assignedTo)patch.owner=patch.assignedTo||(part.assignedTo?'':part.owner||'');
 for(const key of ['subsystem','process','material'])if(key in patch){const value=operationalKey(patch[key]);patch[key]=parts.map(p=>p[key]).find(v=>v?.toLowerCase()===value.toLowerCase())||value;}
 return {...part,...patch};
}
