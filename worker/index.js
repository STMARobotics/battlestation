import {workspaceApi,sessionIdentity} from './workspace-api.js';
import {onshapeSettings,onshapeSourceOptions,readOnshapeParts} from './onshape-api.js';
import {wcpProductData} from './vendors.js';
import {vendorProductData} from '../dist/vendor-catalog.js';
// The build embeds the existing browser files into this module as STATIC_FILES.
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(['/api/scrap','/api/shop/scrap','/api/scrap/acknowledge','/api/session','/api/workspace','/api/reviews','/api/revisions','/api/moves','/api/moves/review','/api/shop/moves','/api/attendance','/api/attendance/members','/api/machines/batches/create','/api/machines/batches/cancel','/api/machines/batches/move','/api/shop/batches/move'].includes(url.pathname)){try{return await workspaceApi(request,env);}catch{return Response.json({error:'Shared workspace service unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}});}}
  if(url.pathname==='/api/vendors/wcp/product'){
   const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
   if(request.method!=='GET')return Response.json({error:'Method not allowed'},{status:405,headers});
   try{return Response.json(await wcpProductData(url.searchParams.get('url')||'',fetch,url.searchParams.get('number')||''),{headers});}catch(err){const error=/^(WCP |Use a WCP )/.test(err.message)?err.message:'Could not resolve the WCP product. Check its link and part number.';return Response.json({error},{status:400,headers});}
  }
  if(url.pathname==='/api/vendors/product'){
   const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
   if(request.method!=='GET')return Response.json({error:'Read-only product lookup only.'},{status:405,headers});
   try{return Response.json(await vendorProductData(url.searchParams.get('vendor')||'',url.searchParams.get('url')||'',url.searchParams.get('number')||''),{headers});}catch{return Response.json({error:'Could not match this vendor product. Check its part number, product link and selected option.'},{status:400,headers});}
  }
  if(url.pathname.startsWith('/api/onshape/')){
   const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
   if(request.method!=='GET')return new Response(JSON.stringify({error:'Method not allowed'}),{status:405,headers:{...headers,Allow:'GET'}});
   // Sites authenticates visitors before forwarding private-site requests.
   // An administrator may select an assembly BOM URL; keys remain server-only.
   try{if(url.pathname==='/api/onshape/status'){const settings=onshapeSettings(env);return new Response(JSON.stringify({configured:settings.configured,canSelectSource:settings.configured||settings.missing.every(m=>m==='Assembly BOM source'),mode:'bom',readOnly:true,missing:settings.missing,sourceCount:settings.sources?.length||0,...(sessionIdentity(request,env).isAdmin?{sources:onshapeSourceOptions(settings)}:{})}),{headers});}
    if(url.pathname==='/api/onshape/parts'){
     const sourceUrl=url.searchParams.get('source')||'';
     if(sourceUrl&&!sessionIdentity(request,env).isAdmin)return Response.json({error:'Only admins may select an Onshape BOM source.'},{status:403,headers});
     return new Response(JSON.stringify(await readOnshapeParts(env,fetch,{sourceUrl})),{headers});
    }
    return new Response(JSON.stringify({error:'Not found'}),{status:404,headers});
   }catch(err){const message=err.message;const safe=/^(Onshape |Invalid Onshape |Configure |Too many |A matching )/.test(message)?message:'The Onshape connection failed. Check the server configuration.';return new Response(JSON.stringify({error:safe}),{status:502,headers});}
  }
  if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});
  const file=STATIC_FILES[url.pathname==='/'?'/index.html':url.pathname];
  if(!file)return new Response('Not found',{status:404});
  return new Response(request.method==='HEAD'?null:file.body,{headers:{'Content-Type':file.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
 }
};
