import {workspaceApi} from './workspace-api.js';
import {accessSettings,adminAccessApi} from './admin-access.js';
import {onshapeSettings,onshapeSourceOptions,readOnshapeParts} from './onshape-api.js';
import {readOnshapeLibrary,onshapeLibraryConnection} from './onshape-library.js';
import {wcpProductData} from './vendors.js';
import {vendorProductData} from '../../ui/src/vendor-catalog.js';

const emails=value=>String(value||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
const logHostedError=(label,error)=>console.error(label,{
 name:error?.name||'Error',
 code:error?.code||error?.$metadata?.httpStatusCode||undefined,
 message:typeof error?.message==='string'?error.message.slice(0,500):undefined,
});
export function publicBoard(w){
 const projects=w.projects.filter(p=>!p.archived),active=new Set(projects.map(p=>p.id));
 const prototypes=(w.prototypes||[]).filter(p=>active.has(p.projectId)).map(p=>({id:p.id,projectId:p.projectId,name:p.name,status:p.status,members:p.members,fields:p.fields.map(f=>({id:f.id,label:f.label,type:f.type,unit:f.unit,value:f.value}))}));
 const designs=(w.designs||[]).filter(d=>active.has(d.projectId)).map(d=>({id:d.id,projectId:d.projectId,name:d.name,cad:d.cad,responsibleId:d.responsibleId,reviewNotes:d.reviewNotes,lastReview:d.lastReview}));
 const cardMembers=new Set([...prototypes.flatMap(p=>p.members),...designs.map(d=>d.responsibleId).filter(Boolean)]);
 const partFields=['id','projectId','name','number','subsystem','material','color','process','quantity','completedQty','acceptedQty','spareTarget','reworkQty','scrapQty','owner','assignedTo','priority','due','status','readiness','blocked','blockReason','blockOwner','blockNext','blockDate','blockExpected','location','revision','sourceMissing','revisionNumber','revisionFamilyId','revisionOf','revisionArchived','supersededBy'];
 const cotsFields=['id','projectId','name','number','vendor','needed','ordered','received','stock','allocated','packSize','location','subsystem','url','eta'];
 return {version:1,schemaVersion:2,demo:false,projects,prototypes,designs,students:w.students.filter(s=>cardMembers.has(s.id)).map(s=>({id:s.id,name:s.name,active:s.active})),materials:[],onshapeProjectId:'',
  parts:w.parts.filter(p=>active.has(p.projectId)).map(p=>({...Object.fromEntries(partFields.filter(k=>p[k]!==undefined).map(k=>[k,p[k]])),notes:'',cad:'',instructions:'',history:[],...(p.moveRequest?{pendingMoveTo:p.moveRequest.to}:{}),...(p.approval?{approval:{status:p.approval.status,reviewedBy:'Admin',...(p.approval.reviewedAt?{reviewedAt:p.approval.reviewedAt}:{})}}:{})})),
  cots:w.cots.filter(p=>active.has(p.projectId)).map(p=>({...Object.fromEntries(cotsFields.filter(k=>p[k]!==undefined).map(k=>[k,p[k]])),reference:'',notes:''}))};
}
export function createHostedApi({getUser,getStore,getEnv,getOnshapeEnv=async env=>env,readBom=readOnshapeParts,readLibrary=readOnshapeLibrary,readVendor=wcpProductData,readCatalog=vendorProductData}){
 return async request=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const reply=(body,status=200)=>Response.json(body,{status,headers});
  try{
   const path=new URL(request.url).pathname,env=await getEnv(request);
   const user=await getUser(request);
   if(!['GET','HEAD'].includes(request.method)&&request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Open the app on its own site before saving.'},403);
   const email=user?.email?.trim().toLowerCase()||'';
   // Roles come from verified server-managed metadata, never a browser field.
   const roles=new Set(user?.roles||[]);
   const store=getStore();
   const accessRow=await store.loadWorkspace();
   const accessWorkspace=accessRow?.workspace||null;
   const access=accessSettings(env,accessWorkspace);access.domain=env.ALLOWED_DOMAIN;
   const admin=!!user?.id&&(access.configured.includes(email)||access.assigned.includes(email)||roles.has('admin'));
   const allowed=admin||roles.has('member')||roles.has('lead')||roles.has('viewer')||['TEAM_MEMBER_EMAILS','LEAD_EMAILS','VIEWER_EMAILS'].some(key=>emails(env[key]).includes(email));
   if(!user?.id||!email||!allowed){
    if(request.method==='GET'&&path==='/api/session')return reply({isAdmin:false,role:'viewer',email,publicView:true});
    if(request.method==='GET'&&path==='/api/workspace'){
     const h=new Headers();h.set('oai-authenticated-user-id','public-board');h.set('oai-authenticated-user-email','public-board@7028.invalid');
     const response=await workspaceApi(new Request(request.url,{headers:h}),{ADMIN_EMAILS:'',VIEWER_EMAILS:'public-board@7028.invalid',STORE:store});
     if(!response.ok)return reply({error:'The board could not be loaded. Retry shortly.'},503);
     const data=await response.json();return reply({...data,workspace:publicBoard(data.workspace),publicView:true});
    }
    return reply({error:email?'Your account is not approved to make changes. Ask an admin to grant access.':'Sign in to make changes.',signInRequired:!email},email?403:401);
   }
   if(path==='/api/admin-access')return adminAccessApi(request,{store,row:accessRow,workspace:accessWorkspace,settings:access,email,isAdmin:admin});
   const serverEnv={...env,ADMIN_EMAILS:admin?email:'',LEAD_EMAILS:roles.has('lead')?email:env.LEAD_EMAILS,VIEWER_EMAILS:roles.has('viewer')?email:env.VIEWER_EMAILS};
   if(['/api/scrap','/api/shop/scrap','/api/scrap/acknowledge','/api/session','/api/workspace','/api/reviews','/api/revisions','/api/moves','/api/moves/review','/api/shop/moves','/api/attendance','/api/attendance/members','/api/machines/batches/create','/api/machines/batches/cancel','/api/machines/batches/move','/api/shop/batches/move'].includes(path)){
    // Strip all incoming platform-identity headers, including spoofed values.
    const h=new Headers(request.headers);for(const k of [...h.keys()])if(k.startsWith('oai-authenticated-'))h.delete(k);
    h.set('oai-authenticated-user-id',user.id);h.set('oai-authenticated-user-email',email);
    if(path!=='/api/session')serverEnv.STORE=store;
    const response=await workspaceApi(new Request(request,{headers:h}),serverEnv);
    if(path==='/api/session'&&response.ok)return reply({...await response.json(),name:String(user.name||user.userMetadata?.full_name||user.userMetadata?.name||'').slice(0,200)});
    return response;
   }
   if(path.startsWith('/api/onshape/')){
    if(!admin)return reply({error:'Only admins can access the Onshape import.'},403);
    if(request.method!=='GET')return reply({error:'Only read-only BOM requests are supported.'},405);
    let onshapeEnv;
    try{
     onshapeEnv=await getOnshapeEnv(env);
    }catch(error){
     logHostedError('7028 Onshape configuration unavailable:',error);
     if(path==='/api/onshape/status')return reply({configured:false,canSelectSource:false,missing:['API access key','API secret key','Assembly BOM source'],mode:'bom',readOnly:true,sourceCount:0,sources:[]});
     return reply({error:'The Onshape connection is unavailable. Check the server configuration and retry.'},502);
    }
    if(path==='/api/onshape/status'){
     let canBrowseLibrary=false;try{canBrowseLibrary=onshapeLibraryConnection(onshapeEnv).available;}catch{}
     try{const settings=onshapeSettings(onshapeEnv);return reply({configured:settings.configured,canSelectSource:canBrowseLibrary,canBrowseLibrary,missing:settings.missing,mode:'bom',readOnly:true,sourceCount:settings.sources?.length||0,sources:onshapeSourceOptions(settings)});}catch(error){logHostedError('7028 Onshape configuration invalid:',error);return reply({configured:false,canSelectSource:canBrowseLibrary,canBrowseLibrary,missing:canBrowseLibrary?['Default BOM links']:['API access key','API secret key'],mode:'bom',readOnly:true,sourceCount:0,sources:[]});}
    }
    if(['/api/onshape/library','/api/onshape/library/workspaces','/api/onshape/library/assemblies'].includes(path)){
     const query=new URL(request.url).searchParams,kind=path.endsWith('/workspaces')?'workspaces':path.endsWith('/assemblies')?'assemblies':'documents';
     try{return reply(await readLibrary(onshapeEnv,{kind,scope:query.get('scope')||'mine',query:query.get('q')||'',offset:Number(query.get('offset')||0),documentId:query.get('document')||'',workspaceId:query.get('workspace')||''}));}
     catch(error){const message=/^Onshape |^Choose a valid Onshape |^Invalid Onshape /.test(error?.message||'')?error.message:'The Onshape library could not be loaded. Try again or paste an assembly BOM link.';return reply({error:message},error.status===400?400:502);}
    }
    if(path==='/api/onshape/parts'){
     const sourceUrl=new URL(request.url).searchParams.get('source')||'';
     if(sourceUrl){try{if(sourceUrl.length>3000)throw Error();onshapeSettings({...onshapeEnv,ONSHAPE_SOURCE_URLS:JSON.stringify([sourceUrl])});}catch{return reply({error:'Use an Onshape assembly BOM link on the connected server.'},400);}}
     try{return reply(await readBom(onshapeEnv,fetch,{sourceUrl,timeoutMs:45000}));}catch(error){logHostedError('7028 Onshape BOM read failed:',error);const message=/^(Onshape |Invalid Onshape |Configure |Too many |A matching |BOM )/.test(typeof error?.message==='string'?error.message:'')?error.message:'The Onshape import could not be read. Check the selected BOM and try again.';return reply({error:message},502);}
    }
   }
   if(path==='/api/vendors/wcp/product'){
    if(request.method!=='GET')return reply({error:'Read-only product lookup only.'},405);
    const url=new URL(request.url);return reply(await readVendor(url.searchParams.get('url')||'',fetch,url.searchParams.get('number')||''));
   }
   if(path==='/api/vendors/product'){
    if(request.method!=='GET')return reply({error:'Read-only product lookup only.'},405);
    const url=new URL(request.url);
    try{return reply(await readCatalog(url.searchParams.get('vendor')||'',url.searchParams.get('url')||'',url.searchParams.get('number')||''));}catch{return reply({error:'Could not match this vendor product. Check its part number, product link and selected option.'},400);}
   }
   return reply({error:'Not found'},404);
  }catch(error){
   // Log only a short diagnostic; never add stack traces or request bodies.
   logHostedError('7028 hosted API failed:',error);
   return reply({error:'The shared service is unavailable. Your saved attempt is retained; retry shortly.'},503);
  }
 };
}
