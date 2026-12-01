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
const parts=names.map((name,i)=>({...makeDemo().parts[0],id:'shop-sample-'+i,projectId:'robot-1',name,number:'7028-26-2-'+(i+1)+'004',subsystem:['Drivetrain','Intake','Shooter','Climber','Drivetrain','Chassis','Chassis'][i],color:['#ffd400','#001489','#ffffff','#000000'][i%4],status:stages[i],quantity:1,completedQty:0,owner:i<2?students[i].name:'',assignedTo:i<4?students[i].name:'',process:i===2?'Lathe':'CNC Mill',cad:'',due:'',blocked:i===3,blockReason:i===3?'Waiting for aluminum stock':'',blockOwner:i===3?'Shop lead':'',blockNext:i===3?'Cut new blank':'',readiness:{drawingReviewed:true,materialReady:true,setupReady:false},history:[]}));
const DB=localDatabase(),env={DB,ADMIN_EMAILS:admin,PUNCHER:{members:async()=>students.map((s,i)=>({id:'puncher-'+i,name:s.name})),presence:async()=>{if(!available)throw Error('Simulated outage');return {source:'Puncher',asOf:new Date().toISOString(),validUntil:new Date(Date.now()+15000).toISOString(),presentStudentIds:students.map(s=>s.id),unlinked:[{name:'Jamie Cooper'}]};}}};
const workspace=normalizeAssignments({version:1,demo:false,parts,cots:[],materials:[],students,attendanceLinks:Object.fromEntries(students.map((s,i)=>[s.id,'puncher-'+i]))});
const headers={'Content-Type':'application/json','oai-authenticated-user-id':admin,'oai-authenticated-user-email':admin};
const saved=await workspaceApi(new Request('http://local/api/workspace',{method:'PUT',headers,body:JSON.stringify({workspace,baseRevision:0})}),env);if(!saved.ok)throw Error(await saved.text());
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:'+port),send=(status,body,type='text/html; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...extra});res.end(body);};
 try{
  if(url.pathname==='/test-offline'||url.pathname==='/test-online'){available=url.pathname==='/test-online';send(303,'','text/plain',{Location:'/?shop=1'});return;}
  if(url.pathname.startsWith('/api/')){const chunks=[];for await(const chunk of req)chunks.push(chunk);const response=await workspaceApi(new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})}),env);send(response.status,Buffer.from(await response.arrayBuffer()),response.headers.get('Content-Type'));return;}
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));if(!file.startsWith(root+path.sep)||file.includes(path.sep+'server'+path.sep)){send(403,'Unavailable');return;}
  let body=await readFile(file);if(url.pathname==='/')body=Buffer.from(body.toString().replace('</body>','<aside class="playground-banner">Local sample data · Simulated Puncher · <a href="/test-offline">Test outage</a> · <a href="/test-online">Restore attendance</a></aside></body>'));
  send(200,body,({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'}[path.extname(file)]||'application/octet-stream'));
 }catch{send(404,'Not found');}
}).listen(port,'127.0.0.1',()=>console.log('Shop mode samples: http://127.0.0.1:'+port+'/?shop=1'));
