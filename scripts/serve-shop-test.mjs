// Isolated local fixtures. This server is never included in hosted builds.
import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {localDatabase} from './local-database.mjs';
import {workspaceApi} from '../worker/workspace-api.js';
import {normalizeAssignments,makeDemo} from '../dist/model.js';
const port=7040,root=path.resolve('dist'),admin='shop-admin@localhost.test';
let available=true;
const students=['Alex Johnson','Beth Lee','Chris Martin','Dana Wilson'].map((name,i)=>({id:'sample-'+i,name,email:'sample'+i+'@localhost.test',active:true}));
const names=['Drive Rail (A)','Intake Plate (B)','Shaft Spacer (A)','Climber Bracket (C)','Drive Rail (B)','Bumper Mount (A)','Battery Tray (D)'];
const stages=['Cutting','Finishing','Not Started','Not Started','Not Started','Not Started','Not Started'];
const parts=names.map((name,i)=>({...makeDemo().parts[0],id:'shop-sample-'+i,projectId:'robot-1',name,number:'7028-26-2-'+(i+1)+'004',subsystem:['Drivetrain','Intake','Shooter','Climber','Drivetrain','Chassis','Chassis'][i],color:['#ffd400','#001489','#ffffff','#000000'][i%4],status:stages[i],quantity:1,completedQty:0,owner:i<2?students[i].name:'',assignedTo:i<4?students[i].name:'',process:[0,2,4,5].includes(i)?'CNC Router':i===6?'Laser':'Mill',stockThickness:i===5?'3.175 mm':i===6?'3 mm':'1/8 in',cad:'',plannedStart:['2026-11-24','2026-11-24','2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04'][i],due:['2026-12-02','2026-11-29','2026-12-05','2026-12-10','2026-12-08','2026-12-09','2026-12-12'][i],blocked:i===3,blockReason:i===3?'Waiting for aluminum stock':'',blockOwner:i===3?'Shop lead':'',blockNext:i===3?'Cut new blank':'',readiness:{drawingReviewed:true,materialReady:true,setupReady:false},history:[]}));
for(let i=0;i<3;i++)parts.push({...parts[i],id:'sample-done-'+i,name:['Intake Spacer (A)','Drive Bracket (A)','Sensor Mount (A)'][i],status:'Done',quantity:1,completedQty:1,owner:students[i].name,assignedTo:students[i].name,plannedStart:'2026-11-22',due:'2026-11-27',blocked:false});
const DB=localDatabase(),env={DB,ADMIN_EMAILS:admin,PUNCHER:{members:async()=>students.map((s,i)=>({id:'puncher-'+i,name:s.name})),presence:async()=>{if(!available)throw Error('Simulated outage');return {source:'Puncher',asOf:new Date().toISOString(),validUntil:new Date(Date.now()+15000).toISOString(),presentStudentIds:students.map(s=>s.id),unlinked:[{name:'Jamie Cooper'}]};}}};
const cots=[['rev','REV','Brushless motor','REV-21-1650',4,0,0],['wcp','WCP','Timing pulley','WCP-0123',6,6,0],['mcmaster','McMaster-Carr','Socket screws','91251A540',20,20,20],['andymark','AndyMark','Traction wheel','am-0001',4,4,2]].map(([id,vendor,name,number,needed,ordered,received])=>({id:'sample-cots-'+id,projectId:'robot-1',vendor,name,number,needed,ordered,received,stock:0,url:'',eta:'2026-12-03',reference:'',notes:''}));
const workspace=normalizeAssignments({version:1,demo:false,parts,cots,materials:[],students,attendanceLinks:Object.fromEntries(students.map((s,i)=>[s.id,'puncher-'+i]))});
workspace.projects[0].deadline='2026-12-15';
const headers={'Content-Type':'application/json','oai-authenticated-user-id':admin,'oai-authenticated-user-email':admin};
const saved=await workspaceApi(new Request('http://local/api/workspace',{method:'PUT',headers,body:JSON.stringify({workspace,baseRevision:0})}),env);if(!saved.ok)throw Error(await saved.text());
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:'+port),send=(status,body,type='text/html; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...extra});res.end(body);};
 try{
  if(url.pathname==='/test-student'||url.pathname==='/test-admin'){send(303,'','text/plain',{Location:'/', 'Set-Cookie':'shop-test-role='+(url.pathname==='/test-student'?'student':'admin')+'; SameSite=Strict; Path=/'});return;}
  if(url.pathname==='/test-offline'||url.pathname==='/test-online'){available=url.pathname==='/test-online';send(303,'','text/plain',{Location:'/?shop=1'});return;}
  if(url.pathname.startsWith('/api/')){const chunks=[];for await(const chunk of req)chunks.push(chunk);const response=await workspaceApi(new Request(url,{method:req.method,headers:{...headers,...(String(req.headers.cookie||'').includes('shop-test-role=student')?{'oai-authenticated-user-id':students[2].id,'oai-authenticated-user-email':students[2].email}:{})},...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})}),env);send(response.status,Buffer.from(await response.arrayBuffer()),response.headers.get('Content-Type'));return;}
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));if(!file.startsWith(root+path.sep)||file.includes(path.sep+'server'+path.sep)){send(403,'Unavailable');return;}
  let body=await readFile(file);if(url.pathname==='/')body=Buffer.from(body.toString().replace('</body>','<aside class="playground-banner">Local sample data · Simulated Puncher · <a href="/test-student">Test student</a> · <a href="/test-admin">Test admin</a> · <a href="/test-offline">Test outage</a> · <a href="/test-online">Restore attendance</a></aside></body>'));
  send(200,body,({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'}[path.extname(file)]||'application/octet-stream'));
 }catch{send(404,'Not found');}
}).listen(port,'127.0.0.1',()=>console.log('Shop mode samples: http://127.0.0.1:'+port+'/?shop=1'));
