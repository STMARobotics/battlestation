import {STATUSES} from './model.js';
import {productionSummary} from './manufacturing.js';
import {partColorDot} from './part-colors.js';
import {studentWorkPlan} from './task-planning.js';
import {machineAvailability,machineBatchFor,machineWaitingReason} from './machines.js';
import {linkedStudent} from './stage-requests.js';
import {batchMoveButton} from './machine-ui.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const DASHBOARDS=['Prototyping','Design','Manufacturing','Assembly','Programming'];
export function productionDashboard(parts){
 const s=productionSummary(parts),total=parts.length;
 return `<div class="production-progress"><strong>${s.finished}/${s.total} Parts Made</strong><span>${s.percent}%</span><progress value="${s.finished}" max="${s.total||1}" aria-label="Parts made"></progress></div><div class="production-counts">${[...STATUSES,'Blocked'].map(stage=>{const count=parts.filter(p=>stage==='Blocked'?p.blocked:p.status===stage).length;return `<div class="stage-stat" role="progressbar" aria-label="${stage}" aria-valuenow="${count}" aria-valuemin="0" aria-valuemax="${total||1}" style="--fill:${total?count/total*100:0}%"><strong>${count}</strong> ${stage}</div>`;}).join('')}</div>`;
}
export function assignedTasks(workspace,identity){
 const email=identity?.email?.trim().toLowerCase();
 if(!email)return [];
 const names=new Set(workspace.students.filter(s=>s.active&&s.email?.toLowerCase()===email).map(s=>s.name));
 const active=new Set((workspace.projects||[]).filter(p=>!p.archived).map(p=>p.id));
 return workspace.parts.filter(p=>!p.revisionArchived&&(!workspace.projects||active.has(p.projectId))&&p.status!=='Done'&&(names.has(p.assignedTo||p.owner)||names.has(p.moveRequest?.worker)));
}
export function todoTable(workspace,identity){
 const rows=assignedTasks(workspace,identity);
 const student=linkedStudent(workspace,identity),plan=student?studentWorkPlan(workspace,student):null,p=plan?.current;
 const waiting=p?machineWaitingReason(workspace,p,student.id)||plan.reason:'',batch=p?machineBatchFor(workspace,p):null;
 const now=p?`<article class="todo-now"><span class="eyebrow">${waiting?'Waiting':'Do now'}${plan.alternative?' · Available job':''}</span><h3>${esc(p.name)}</h3><p>${esc(p.number)} · ${esc(p.process)}${p.stockThickness?' · '+esc(p.stockThickness):''}</p><p>${esc(waiting||machineAvailability(workspace,p).message||'Continue your current work.')}</p><button class="primary" data-task="${esc(p.id)}">Open task</button>${batch?batchMoveButton(workspace,batch,false,student):''}</article>`:'';
 const batches=(workspace.machineBatches||[]).filter(b=>!b.cancelledAt&&b.operatorId===student?.id&&workspace.parts.some(p=>b.partIds.includes(p.id)&&['Not Started','Cutting'].includes(p.status)));
 return `<section class="admin-section"><div class="machine-heading"><div><h2>My work</h2><p class="helper">Available work comes first. Machine queues cover all projects.</p></div>${student?'<button class="primary" data-build-batch>Build a batch</button>':''}</div>${now}${batches.filter(b=>b.id!==batch?.id).map(b=>`<div class="todo-batch"><strong>${esc(b.name)}</strong><span>${b.partIds.length} cards · ${esc(b.stockThickness)}</span>${batchMoveButton(workspace,b,false,student)}</div>`).join('')}${rows.length?`<div class="table-wrap"><table><thead><tr><th>Part name and number</th><th>Project</th><th>Subsystem</th><th>Stage / machine</th><th>Color</th><th>Due</th></tr></thead><tbody>${[...rows].sort((a,b)=>Number(!!machineWaitingReason(workspace,a,student?.id))-Number(!!machineWaitingReason(workspace,b,student?.id))).map(p=>`<tr><td><button class="part-name" data-task="${esc(p.id)}">${esc(p.name)}</button><div class="part-number">${esc(p.number)}</div></td><td>${esc(workspace.projects.find(x=>x.id===p.projectId)?.name)} · ${esc(workspace.projects.find(x=>x.id===p.projectId)?.year)}</td><td>${esc(p.subsystem||'Not set')}</td><td>${esc(p.status)}${p.moveRequest?' · Awaiting '+esc(p.moveRequest.to)+' approval':''}${p.blocked?' · Blocked':''}<small class="todo-machine-note">${esc(machineWaitingReason(workspace,p,student?.id))}</small></td><td class="part-color-cell">${partColorDot(p.color)}</td><td>${esc(p.due||'Not set')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><h3>No assigned tasks</h3><p>Use an available job above, build a batch, or ask your lead for work.</p></div>'}</section>`;
}
