import {assignProjectSubsystems,parseTeamPartNumber,projectSubsystemRules} from './subsystem-rules.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function initSubsystemAssignments({root,getWorkspace,getProject,save,onChanged,canManage=()=>false}){
 let project='',dirty=false,busy=false,visible=false,baseline={},fingerprint='';
 const readRules=()=>Object.fromEntries([...root.querySelectorAll('[data-assignment-code]')].map(el=>[el.dataset.assignmentCode,el.value.trim()]).filter(([,name])=>name));
 function message(text){const target=root.querySelector('[data-assignment-message]');if(target)target.textContent=text;}
 function preview(){
  try{const count=assignProjectSubsystems(getWorkspace(),project,readRules()).changed;message(count+' part card'+(count===1?'':'s')+' will be updated. Future BOM imports use these assignments.');}catch(err){message(err.message);}
 }
 function paint(rules){
  const w=getWorkspace(),p=w.projects.find(p=>p.id===project),parts=w.parts.filter(p=>p.projectId===project&&!p.revisionArchived);
  const codes=Array.from({length:10},(_,n)=>String(n));
  root.innerHTML='<summary>Subsystem assignments <span>'+esc(p.name)+'</span></summary><form class="subsystem-assignment-form"><p>Use the first digit of the last number: 7028-26-2-<strong>1</strong>004 belongs to code <strong>1</strong>.</p><div class="subsystem-assignment-rows">'+codes.map(code=>{
   const matching=parts.filter(p=>parseTeamPartNumber(p.number)?.subsystemCode===code);
   return '<label class="subsystem-assignment-row"><span><strong>'+esc(code)+'xxx</strong><small>'+matching.length+' part card'+(matching.length===1?'':'s')+'</small></span><input data-assignment-code="'+esc(code)+'" aria-label="Subsystem for code '+esc(code)+'" value="'+esc(rules[code]||'')+'" placeholder="Subsystem name" maxlength="100"></label>';
  }).join('')+'</div><p class="helper">Names apply to matching parts in '+esc(p.name)+'. Leaving a name blank stops that rule and keeps existing part labels. Previous versions stay unchanged.</p><div class="subsystem-assignment-save"><p role="status" data-assignment-message></p><button class="primary" type="submit">Save assignments</button></div></form>';
  preview();
 }
 function render(show){
  if(!canManage()){root.hidden=true;root.innerHTML='';root.open=false;project='';dirty=false;fingerprint='';visible=false;return;}
  visible=show;root.hidden=!show;if(!show)return;
  if(busy){if(project!==getProject())root.hidden=true;return;}
  const w=getWorkspace(),id=getProject(),rules=projectSubsystemRules(w,id);
  const key=JSON.stringify([id,rules,w.parts.filter(p=>p.projectId===id).map(p=>[p.id,p.number,p.subsystem,p.revisionArchived])]);
  if(project===id&&(busy||dirty||key===fingerprint))return;
  if(project!==id){dirty=false;root.open=false;}
  project=id;baseline=structuredClone(w.subsystemRules?.[id]||{});fingerprint=key;paint(rules);
 }
 root.oninput=e=>{if(!canManage())return;if(e.target.matches('[data-assignment-code]')){dirty=true;preview();}};
 root.onsubmit=async e=>{
  e.preventDefault();if(!canManage()){render(false);return;}if(busy)return;
  const w=getWorkspace(),id=project;
  if(JSON.stringify(w.subsystemRules?.[id]||{})!==JSON.stringify(baseline)){message('Assignments changed on another screen. Refresh the app to review the latest rules before saving.');return;}
  const rules=readRules();let result;
  try{result=assignProjectSubsystems(w,id,rules);}catch(err){message(err.message);return;}
  busy=true;for(const el of root.querySelectorAll('input,select,button'))el.disabled=true;message('Saving assignments…');
  let feedback='';
  try{if(!await save(result.workspace))throw Error('The assignments were not saved. Check the sync status.');dirty=false;fingerprint='';feedback='Saved · '+result.changed+' part card'+(result.changed===1?'':'s')+' updated. Future imports use these assignments.';}
  catch(err){feedback='Not saved: '+err.message;}
  finally{busy=false;onChanged();render(visible);if(project===id)message(feedback);for(const el of root.querySelectorAll('input,select,button'))el.disabled=false;}
 };
 return {render};
}
