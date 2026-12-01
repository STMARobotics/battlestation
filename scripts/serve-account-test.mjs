// Isolated account UI samples. No provider calls, credentials or hosted records.
import http from 'node:http';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {createHostedApi} from '../server/hosted-api.js';
import {localDatabase} from './local-database.mjs';
import {normalizeAssignments,makeDemo} from '../dist/model.js';
const port=7042,origin='http://127.0.0.1:'+port,root=path.resolve('netlify-public');
const db=localDatabase(),env={ADMIN_EMAILS:'owner@sample.test',ALLOWED_DOMAIN:'sample.test'};
const samples={admin:{id:'sample-owner',name:'Sample Coach',email:'owner@sample.test',roles:[]},student:{id:'sample-student',name:'Sample Student',email:'student@sample.test',roles:['member']}};
const students=[{id:'sample-student',name:'Sample Student',email:samples.student.email,active:true},{id:'alex',name:'Alex Sample',email:'alex@sample.test',active:true}];
const base={...makeDemo().parts[0],projectId:'robot-1',quantity:1,completedQty:0,readiness:{drawingReviewed:true,materialReady:true},blocked:false,process:'Mill',history:[],cad:''};
const parts=[{...base,id:'alex-rail',name:'Sample Rail (Alex)',assignedTo:'Alex Sample',owner:'Alex Sample',status:'Finishing'},{...base,id:'alex-plate',name:'Sample Plate (Alex)',assignedTo:'Alex Sample',owner:'',status:'Not Started'},{...base,id:'student-rail',name:'My Sample Part',assignedTo:'Sample Student',owner:'',status:'Not Started'}];
const workspace=normalizeAssignments({version:1,demo:false,parts,cots:[],materials:[],students});
const attendance={presence:async()=>({source:'Puncher',asOf:new Date().toISOString(),validUntil:new Date(Date.now()+15000).toISOString(),presentStudentIds:students.map(s=>s.id),unlinked:[]}),members:async()=>[]};
await db.prepare('INSERT OR IGNORE INTO workspace_state (id,state_json,revision) VALUES (?,?,?)').bind('team',JSON.stringify(workspace),1).run();
const bundle=await build({entryPoints:['netlify/browser-auth.js'],bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'isolated-identity',setup(b){b.onResolve({filter:/^@netlify\/identity$/},()=>({path:'sample',namespace:'sample'}));b.onLoad({filter:/.*/,namespace:'sample'},()=>({contents:`export const getUser=async()=>fetch('/test/identity').then(r=>r.json());export const getSettings=async()=>({providers:{google:false},disableSignup:true});export const logout=async()=>{await fetch('/test/logout')};export const handleAuthCallback=async()=>null;const unavailable=async()=>{throw Error('Local sample only. Use the sample account links below.')};export {unavailable as login,unavailable as signup,unavailable as oauthLogin,unavailable as acceptInvite,unavailable as updateUser,unavailable as requestPasswordRecovery};`,loader:'js'}));}}]});
http.createServer(async(req,res)=>{
 const url=new URL(req.url,origin),send=(status,body,type='text/html; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...extra});res.end(body);};
 const role=String(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith('sample-account='))?.split('=')[1],identity=samples[role]||null;
 try{
  if(url.pathname==='/test/identity'){send(200,JSON.stringify(identity),'application/json');return;}
  if(url.pathname==='/test/logout'){send(200,'{}','application/json',{'Set-Cookie':'sample-account=; Path=/; SameSite=Strict; Max-Age=0'});return;}
  if(['/test-admin','/test-student','/test-guest'].includes(url.pathname)){send(303,'','text/plain',{Location:'/', 'Set-Cookie':'sample-account='+(url.pathname==='/test-admin'?'admin':url.pathname==='/test-student'?'student':'')+'; Path=/; SameSite=Strict'});return;}
  if(url.pathname.startsWith('/api/')){const chunks=[];for await(const chunk of req)chunks.push(chunk);const api=createHostedApi({getUser:async()=>identity,getEnv:()=>env,getWorkspaceDatabase:()=>db,getAttendance:()=>attendance});const response=await api(new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})}));send(response.status,Buffer.from(await response.arrayBuffer()),'application/json');return;}
  if(url.pathname==='/hosting-auth.js'){send(200,bundle.outputFiles[0].contents,'application/javascript');return;}
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));if(!file.startsWith(root+path.sep)){send(403,'Unavailable');return;}
  let body=await readFile(file);if(url.pathname==='/app-shell.html')body=Buffer.from(body.toString()+'<aside class="playground-banner">Local sample accounts only · <a href="/test-guest">Guest</a> · <a href="/test-student">Student</a> · <a href="/test-admin">First admin</a></aside>');
  send(200,body,({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'}[path.extname(file)]||'application/octet-stream'));
 }catch{send(404,'Not found');}
}).listen(port,'127.0.0.1',()=>console.log('Local account samples: '+origin));
