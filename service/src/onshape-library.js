import {createHash} from 'node:crypto';
import {readOnshapeJson} from './onshape-api.js';

const id=value=>typeof value==='string'&&/^[a-f0-9]{24}$/i.test(value);
const invalid=message=>Object.assign(Error(message),{status:400});
const name=value=>typeof value==='string'?value.trim().slice(0,200):'';
const scopes={mine:0,created:1,shared:2,recent:5};
const cache=new Map();
export function onshapeLibraryConnection(env){
 if(!env.ONSHAPE_ACCESS_KEY||!env.ONSHAPE_SECRET_KEY)return {available:false};
 const base=new URL(env.ONSHAPE_BASE_URL||'https://cad.onshape.com');
 if(base.protocol!=='https:'||!base.hostname.endsWith('.onshape.com')||base.port||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('Invalid Onshape server configuration.');
 return {available:true,origin:base.origin};
}
export async function readOnshapeLibrary(env,{kind='documents',scope='mine',query='',offset=0,documentId='',workspaceId=''}={},fetcher=fetch){
 const connection=onshapeLibraryConnection(env);
 if(!connection.available)throw Error('Onshape API keys are not configured.');
 const url=new URL(connection.origin+'/api/v16/documents');
 if(kind==='documents'){
  if(!Object.hasOwn(scopes,scope)||typeof query!=='string'||query.length>100||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw invalid('Invalid Onshape document search.');
  url.search=new URLSearchParams({q:query.trim(),filter:String(scopes[scope]),offset:String(offset),limit:'20',sortColumn:'modifiedAt',sortOrder:'desc'}).toString();
 }else{
  if(!id(documentId))throw invalid('Choose a valid Onshape document.');
  if(kind==='workspaces')url.pathname+='/d/'+documentId+'/workspaces';
  else if(kind==='assemblies'){
   if(!id(workspaceId))throw invalid('Choose a valid Onshape workspace.');
   url.pathname+='/d/'+documentId+'/w/'+workspaceId+'/elements';
   url.search=new URLSearchParams({elementType:'ASSEMBLY',withThumbnails:'false'}).toString();
  }else throw invalid('Invalid Onshape library request.');
 }
 const key=createHash('sha256').update(JSON.stringify([env.ONSHAPE_ACCESS_KEY,env.ONSHAPE_SECRET_KEY,url.href])).digest('hex');
 const previous=cache.get(key);if(previous&&previous.expires>Date.now())return previous.result;
 const result=(async()=>{
  const data=await readOnshapeJson(url,env,fetcher,AbortSignal.timeout(8000),512000);
  if(kind==='documents'){
   if(!data||!Array.isArray(data.items)||data.items.length>20)throw Error('Onshape returned an unexpected document list.');
   const documents=data.items.filter(d=>id(d.id)&&name(d.name)&&!d.isContainer&&d.resourceType!=='folder'&&!d.deletedAt&&!d.trashed).map(d=>({id:d.id,name:name(d.name)}));
   let nextOffset=null;
   if(data.next){
    const next=new URL(data.next,connection.origin),value=Number(next.searchParams.get('offset'));
    // Read only a bounded page number, never follow an upstream URL.
    if(next.origin!==connection.origin||next.pathname!==url.pathname||!Number.isSafeInteger(value)||value<=offset||value>100000)throw Error('Onshape returned invalid document pagination.');
    nextOffset=value;
   }
   return {documents,offset,nextOffset};
  }
  const rows=Array.isArray(data)?data:data?.items;
  if(!Array.isArray(rows)||rows.length>1000)throw Error('Onshape returned an unexpected tab or workspace list.');
  const items=rows.filter(row=>id(row.id)&&name(row.name)&&(kind!=='assemblies'||row.elementType==='ASSEMBLY')).map(row=>({id:row.id,name:name(row.name),...(kind==='assemblies'?{url:connection.origin+'/documents/'+documentId+'/w/'+workspaceId+'/e/'+row.id}:{})}));
  return kind==='workspaces'?{workspaces:items}:{assemblies:items};
 })();
 if(cache.size>=100){for(const [k,v] of cache)if(v.expires<=Date.now())cache.delete(k);if(cache.size>=100)cache.delete(cache.keys().next().value);}
 cache.set(key,{expires:Date.now()+30000,result});
 try{return await result;}catch(error){cache.delete(key);throw error;}
}
