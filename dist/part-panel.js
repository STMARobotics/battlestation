import {stockThicknessKey} from './machines.js';
import {PART_COLOR_PALETTE,partColorDot} from './part-colors.js';
import {STATUSES} from './model.js';
import {operationalKey} from './operations.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const input=(name,label,value,type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="500" ${extra}></label>`;
const select=(name,label,values,value)=>`<label>${label}<select name="${name}">${values.map(v=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(v||'Unassigned')}</option>`).join('')}</select></label>`;
export const PROCESS_OPTIONS=Object.freeze(['Mill','CNC Mill','Lathe','CNC Lathe','CNC Router','Laser','Big Laser','Other']);
export function processField(value='',label='Process'){
 const selected=PROCESS_OPTIONS.find(option=>option.toLowerCase()===String(value).trim().toLowerCase())||value;
 return `<label>${esc(label)}<select name="process" aria-label="${esc(label)}"><option value="" ${!selected?'selected':''}>Choose process</option>${PROCESS_OPTIONS.map(option=>`<option value="${option}" ${option===selected?'selected':''}>${option}</option>`).join('')}${selected&&!PROCESS_OPTIONS.includes(selected)?`<option value="${esc(selected)}" selected>Current: ${esc(selected)}</option>`:''}</select></label>`;
}
export function partCadLink(part){
 const value=String(part.cad||'').trim();
 try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return '';}catch{return '';}
 return `<a class="secondary part-cad-link" href="${esc(value)}" target="_blank" rel="noopener noreferrer">Open CAD <span aria-hidden="true">↗</span></a>`;
}
export function partDetailsFields(part,students,canManage=false){
 if(!canManage)return `<div class="part-overview"><p>${partColorDot(part.color)}${esc(part.number||'No part number')} · ${esc(part.status)}</p><p>${esc(part.subsystem||'No subsystem')} · ${esc(part.assignedTo||part.owner||'Unassigned')}</p><p>${esc(part.material||'Material not set')} · ${esc(part.process||'Process not set')}</p></div>`;
 const assigned=part.assignedTo||'',names=[...new Set([...students.filter(s=>s.active).map(s=>s.name),...(assigned?[assigned]:[])])].sort();
 return '<section class="part-details-section"><div class="form-grid">'+
 `<label class="full">Part name<input name="name" value="${esc(part.name)}" maxlength="500" required></label>`+
 input('number','Part number',part.number)+input('subsystem','Subsystem',part.subsystem)+
 input('material','Material',part.material)+input('stockThickness','Stock thickness (in or mm)',part.stockThickness||'', 'text','placeholder="1/8 in or 3 mm"')+processField(part.process)+
 select('assignedTo','Assigned student',['',...names],assigned)+select('status','Stage',STATUSES,part.status)+
 select('priority','Priority',['Low','Normal','High'],part.priority)+
 input('plannedStart','Planned start',part.plannedStart||'','date')+input('due','Due date',part.due,'date')+`<label>Color<select name="color"><option value="">Not specified</option>${PART_COLOR_PALETTE.map(c=>`<option value="${c.value}" ${c.value===part.color?'selected':''}>${c.label}</option>`).join('')}</select></label>`+
 input('cad','Drawing / CAD link',part.cad,'url')+'</div></section>';
}
export function readPartDetails(form,part,students,parts=[]){
 const patch={};
 for(const key of ['name','number','subsystem','material','stockThickness','process','assignedTo','plannedStart','due','color','priority','cad']){
  if(!form.elements[key])continue;
  patch[key]=form.elements[key].value.trim();
 }
 if(patch.stockThickness&&!stockThicknessKey(patch.stockThickness))throw Error('Include stock thickness units, for example 1/8 in or 3 mm.');
 if(patch.assignedTo&&!students.some(s=>s.active&&s.name===patch.assignedTo))throw Error('Choose an active student for the assignment.');
 if('assignedTo'in patch&&patch.assignedTo!==part.assignedTo)patch.owner=patch.assignedTo||(part.assignedTo?'':part.owner||'');
 for(const key of ['subsystem','process','material'])if(key in patch){const value=operationalKey(patch[key]);patch[key]=parts.map(p=>p[key]).find(v=>v?.toLowerCase()===value.toLowerCase())||value;}
 return {...part,...patch};
}
