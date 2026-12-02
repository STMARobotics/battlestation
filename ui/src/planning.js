import {localDateKey,productionSummary} from './manufacturing.js';
export function planningDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return false;const date=new Date(value+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;}
export function validPlanning(w){if(w.projects!==undefined&&!Array.isArray(w.projects))return false;return w.parts.every(p=>!p||p.plannedStart===undefined||typeof p.plannedStart==='string'&&(!p.plannedStart||planningDate(p.plannedStart)&&(!p.due||p.plannedStart<=p.due)))&&(w.projects||[]).every(p=>p&&(p.deadline===undefined||typeof p.deadline==='string'&&(!p.deadline||planningDate(p.deadline))));}
export function currentProjectParts(w,id){return w.parts.filter(p=>p.projectId===id&&!p.revisionArchived);}
export function subsystemProgress(parts){return [...new Set(parts.map(p=>p.subsystem||'Unassigned subsystem'))].sort().map(name=>{const rows=parts.filter(p=>(p.subsystem||'Unassigned subsystem')===name);return {name,...productionSummary(rows),cards:rows.length};});}
const planningDay=value=>Date.parse(value+'T12:00:00Z');
export function projectTimeline(w,projectId,{today=localDateKey(),allDates=false}={}){
 const parts=currentProjectParts(w,projectId),day=86400000,project=w.projects.find(p=>p.id===projectId);
 const byPart=new Map();for(const entry of w.auditLog||[])if(entry.kind==='parts'&&entry.changes?.status){if(!byPart.has(entry.id))byPart.set(entry.id,[]);byPart.get(entry.id).push(entry);}
 const rows=parts.map(p=>{
  const audits=byPart.get(p.id)||[],actualStart=audits.filter(a=>a.changes?.status?.after==='Cutting').map(a=>a.at).concat((p.history||[]).filter(h=>h.label==='Cutting').map(h=>h.at)).filter(at=>Number.isFinite(Date.parse(at))).sort()[0];
  const completed=audits.filter(a=>a.changes?.status?.after==='Done').map(a=>a.at).filter(at=>Number.isFinite(Date.parse(at))).sort().at(-1);
  const start=p.plannedStart||(actualStart?localDateKey(new Date(actualStart)):''),end=p.plannedStart?p.due||start:actualStart?(p.status==='Done'?(completed?localDateKey(new Date(completed)):localDateKey(new Date(actualStart))):today):p.due||'';
  return {part:p,start,end,due:p.due||'',kind:p.plannedStart?'planned':actualStart?'actual':'deadline'};
 });
 const dates=rows.flatMap(r=>[r.start,r.end,r.due]).concat(project?.deadline||'').filter(planningDate),anchor=planningDay(today);
 const start=allDates?Math.min(anchor-7*day,...dates.map(planningDay))-2*day:anchor-14*day,end=allDates?Math.max(anchor+7*day,...dates.map(planningDay))+2*day:anchor+42*day;
 const percent=date=>Math.max(0,Math.min(100,(planningDay(date)-start)/(end-start)*100));
 const scheduled=rows.filter(r=>r.start||r.due),visible=scheduled.filter(r=>planningDay(r.end||r.due)>=start&&planningDay(r.start||r.due)<=end).sort((a,b)=>Number(a.part.status==='Done')-Number(b.part.status==='Done')||(planningDate(a.due)?a.due:'9999-12-31').localeCompare(planningDate(b.due)?b.due:'9999-12-31'));
 const ticks=[];const step=Math.max(7,Math.ceil((end-start)/day/12/7)*7);for(let date=start;date<=end;date+=step*day)ticks.push({at:percent(new Date(date).toISOString().slice(0,10)),label:new Date(date).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'})});
 return {rows:visible.map(r=>({...r,left:percent(r.start||r.due),width:Math.max(0,percent(r.end||r.due)-percent(r.start||r.due)),dueAt:r.due?percent(r.due):null,dueVisible:!!r.due&&planningDay(r.due)>=start&&planningDay(r.due)<=end})),ticks,todayAt:percent(today),deadline:project?.deadline||'',deadlineAt:project?.deadline?percent(project.deadline):null,deadlineVisible:!!project?.deadline&&planningDay(project.deadline)>=start&&planningDay(project.deadline)<=end,unscheduled:rows.length-scheduled.length,outside:scheduled.length-visible.length,start:new Date(start).toISOString().slice(0,10),end:new Date(end).toISOString().slice(0,10)};
}
