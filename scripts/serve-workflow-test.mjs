// Local playground only. This file is never included in the Netlify build.
import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {localDatabase} from './local-database.mjs';
import {workspaceApi} from '../worker/workspace-api.js';
import {normalizeAssignments} from '../dist/model.js';

const studentPort=7037,adminPort=7038;
const email='test@stmarobotics.org',password='test';
const session=randomBytes(32).toString('hex');
const root=path.resolve('dist');
await mkdir('outputs',{recursive:true});
const env={DB:localDatabase('outputs/student-playground.sqlite'),ADMIN_EMAILS:'test-admin@localhost.test'};
const {default:worker}=await import(pathToFileURL(path.resolve('dist/server/index.js')));
const headers={'oai-authenticated-user-id':'local-test-admin','oai-authenticated-user-email':env.ADMIN_EMAILS,'Content-Type':'application/json'};
const current=await workspaceApi(new Request('http://localhost/api/workspace',{headers}),env);
if(!(await current.json()).initialized){
 const readiness={drawingReviewed:true,materialReady:true,setupReady:true};
 const parts=[['rail','Drive Rail (A)','Not Started',true],['plate','Intake Plate (A)','Cutting',true],['spacer','Shaft Spacer (A)','Finishing',true],['prep','Climber Bracket (A)','Not Started',false]].map(([id,name,status,ready],n)=>({
  id:'playground-'+id,projectId:'practice',name,number:'7028-26-2-'+(n+1)+'004',subsystem:['Drivetrain','Intake','Shooter','Climber'][n],quantity:1,completedQty:0,
  owner:status==='Not Started'?'':'Test Student',assignedTo:'Test Student',material:'6061 aluminum',process:n===2?'Lathe':'Mill',cad:'',due:'',priority:'Normal',status,
  color:['#ffd400','#001489','#ffffff','#000000'][n],blocked:false,notes:'',history:[],readiness:ready?readiness:{drawingReviewed:false,materialReady:false,setupReady:false}
 }));
 const workspace=normalizeAssignments({version:1,demo:false,parts,materials:[],cots:[],projects:[{id:'practice',name:'Practice Robot',year:2026,archived:false}],students:[{id:'test-student',name:'Test Student',email,active:true}],onshapeProjectId:'practice'});
 const saved=await workspaceApi(new Request('http://localhost/api/workspace',{method:'PUT',headers,body:JSON.stringify({workspace,baseRevision:0})}),env);
 if(!saved.ok)throw Error('Could not prepare the isolated student playground.');
}
const loginPage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Student test login · BattleStation</title><link rel="stylesheet" href="/styles.css"><body><main style="max-width:440px;margin:8vh auto;padding:24px"><span class="team-number">7028</span><h1>Student test login</h1><p>Local practice workspace with sample parts.</p><form action="/test-login" method="post"><label>Email<input name="email" type="email" autocomplete="username" value="${email}" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><p id="error" role="alert"></p><button class="primary">Sign in as student</button></form><p>Test password: <strong>test</strong></p><p><a href="http://127.0.0.1:${adminPort}/" target="_blank" rel="noopener">Open test admin</a> to approve moves.</p></main></body></html>`;
const bom={parts:[{key:'practice-bom',number:'7028-26-2-5004',name:'Practice Mount',quantity:2,material:'6061 aluminum',cad:'https://cad.onshape.com/documents/practice/w/practice/e/practice',color:'#ffd400'}],cots:[]};
const cookieName='7028-student-playground';
for(const [port,admin] of [[studentPort,false],[adminPort,true]]){
 const server=http.createServer(async(req,res)=>{
  const send=(status,body,type='text/html; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',...extra});res.end(body);};
  try{
   const url=new URL(req.url,'http://127.0.0.1:'+port);
   if(!admin&&req.method==='POST'&&url.pathname==='/test-login'){
    if(req.headers.origin!==url.origin){send(403,'Open the local playground before signing in.');return;}
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>4096){send(413,'Request too large');return;}}
    const form=new URLSearchParams(raw),entered=Buffer.from(form.get('password')||''),expected=Buffer.from(password);
    if(form.get('email')?.trim().toLowerCase()!==email||entered.length!==expected.length||!timingSafeEqual(entered,expected)){send(401,loginPage.replace('<p id="error" role="alert"></p>','<p id="error" role="alert">Check the test email and password.</p>'));return;}
    send(303,'','text/plain',{Location:'/', 'Set-Cookie':cookieName+'='+session+'; HttpOnly; SameSite=Strict; Path=/'});return;
   }
   const signedIn=admin||String(req.headers.cookie||'').split(';').some(c=>c.trim()===cookieName+'='+session);
   if(req.url.startsWith('/api/')){
    if(!signedIn){send(401,JSON.stringify({error:'Sign in to the local student playground.'}),'application/json');return;}
    if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==url.origin){send(403,'{}','application/json');return;}
    if(url.pathname.startsWith('/api/onshape/')&&!admin){send(403,JSON.stringify({error:'Only admins can import.'}),'application/json');return;}
    if(url.pathname==='/api/onshape/status'){send(200,JSON.stringify({configured:true,sources:[{url:'https://cad.onshape.com/documents/practice/w/practice/e/practice',label:'Practice BOM (sample data)'}]}),'application/json');return;}
    if(url.pathname==='/api/onshape/parts'){send(200,JSON.stringify(bom),'application/json');return;}
    const chunks=[];for await(const c of req)chunks.push(c);
    const identityHeaders=new Headers(req.headers);identityHeaders.set('oai-authenticated-user-id',admin?'playground-admin':'playground-student');identityHeaders.set('oai-authenticated-user-email',admin?env.ADMIN_EMAILS:email);
    const response=await worker.fetch(new Request(url,{method:req.method,headers:identityHeaders,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})}),env);
    send(response.status,Buffer.from(await response.arrayBuffer()),response.headers.get('Content-Type'));return;
   }
   if(url.pathname==='/'&&!signedIn){send(200,loginPage);return;}
   const pathname=decodeURIComponent(url.pathname),file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
   if(!file.startsWith(root+path.sep)||pathname.startsWith('/server/')||pathname.startsWith('/.openai/')){send(403,'Unavailable');return;}
   let body=await readFile(file);
   if(pathname==='/')body=Buffer.from(body.toString().replace('</body>','<aside class="playground-banner">Local test data · '+(admin?'Test admin':'Test Student')+' · <a href="http://127.0.0.1:'+(admin?studentPort:adminPort)+'/" target="_blank" rel="noopener">Open '+(admin?'student login':'test admin')+'</a></aside></body>'));
   send(200,body,({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'}[path.extname(file)]||'application/octet-stream'));
  }catch{send(404,'Not found');}
 });
 server.listen(port,'127.0.0.1',()=>console.log((admin?'Test admin':'Student login')+': http://127.0.0.1:'+port+'/'));
}
