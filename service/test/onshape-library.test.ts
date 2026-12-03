import {describe,it,expect} from 'vitest';
import {readOnshapeLibrary,onshapeLibraryConnection} from '../src/onshape-library.js';
import {createHostedApi} from '../src/hosted-api.js';
import {memoryStore} from '../../ui/test/memory-store.js';
import {normalizeAssignments} from '../../ui/src/model.js';

const did='a'.repeat(24),wid='b'.repeat(24),eid='c'.repeat(24);
let serial=0;
const env=()=>({ONSHAPE_ACCESS_KEY:'library-test-'+serial++,ONSHAPE_SECRET_KEY:'synthetic-secret',ONSHAPE_SOURCE_URLS:'[]'});
describe('admin Onshape library browsing',()=>{
 it('works without configured BOM links and returns only bounded document metadata',async()=>{
  const settings=env();expect(onshapeLibraryConnection(settings).available).toBe(true);
  let calls=0;const fetcher:typeof fetch=async(input,options)=>{
   calls++;const url=new URL(String(input));expect(url.origin).toBe('https://cad.onshape.com');expect(url.pathname).toBe('/api/v16/documents');
   expect(url.searchParams.get('limit')).toBe('20');expect(url.searchParams.get('filter')).toBe('2');expect(url.searchParams.get('q')).toBe('Robot');
   expect(options?.method).toBe('GET');expect(options?.redirect).toBe('manual');
   return Response.json({items:[{id:did,name:'Robot 2',owner:{email:'private@example.test'},description:'private'}, {id:wid,name:'Folder',isContainer:true}],next:'https://cad.onshape.com/api/v16/documents?offset=20'});
  };
  const result=await readOnshapeLibrary(settings,{scope:'shared',query:'Robot'},fetcher);
  expect(result).toEqual({documents:[{id:did,name:'Robot 2'}],offset:0,nextOffset:20});
  await readOnshapeLibrary(settings,{scope:'shared',query:'Robot'},fetcher);expect(calls).toBe(1);
  expect(JSON.stringify(result)).not.toMatch(/private|secret|Authorization/);
 });
 it('loads workspaces and assembly tabs only for the selected document with no geometry scan',async()=>{
  const settings=env(),paths:string[]=[];
  const fetcher:typeof fetch=async(input,options)=>{
   const url=new URL(String(input));paths.push(url.pathname);expect(options?.method).toBe('GET');
   if(url.pathname.endsWith('/workspaces'))return Response.json([{id:wid,name:'Main'}]);
   expect(url.searchParams.get('elementType')).toBe('ASSEMBLY');expect(url.searchParams.get('withThumbnails')).toBe('false');
   return Response.json([{id:eid,name:'Robot assembly',elementType:'ASSEMBLY'},{id:did,name:'Part studio',elementType:'PARTSTUDIO'}]);
  };
  expect(await readOnshapeLibrary(settings,{kind:'workspaces',documentId:did},fetcher)).toEqual({workspaces:[{id:wid,name:'Main'}]});
  const result=await readOnshapeLibrary(settings,{kind:'assemblies',documentId:did,workspaceId:wid},fetcher);
  expect(result).toEqual({assemblies:[{id:eid,name:'Robot assembly',url:`https://cad.onshape.com/documents/${did}/w/${wid}/e/${eid}`}]});
  expect(paths).toEqual([`/api/v16/documents/d/${did}/workspaces`,`/api/v16/documents/d/${did}/w/${wid}/elements`]);
 });
 it('rejects invalid IDs and pagination without fetching arbitrary URLs',async()=>{
  const settings=env();let calls=0;const fetcher:typeof fetch=async()=>{calls++;return Response.json({items:[],next:'https://attacker.example/documents?offset=20'});};
  for(const options of [{scope:'public'}, {offset:-1}, {offset:1.5}, {kind:'workspaces',documentId:'../../secrets'}, {kind:'assemblies',documentId:did,workspaceId:'https://attacker.example'}]){
   await expect(readOnshapeLibrary(settings,options,fetcher)).rejects.toThrow();
  }
  expect(calls).toBe(0);await expect(readOnshapeLibrary(settings,{},fetcher)).rejects.toThrow('pagination');expect(calls).toBe(1);
 });
 it('does not cache failed requests or reuse metadata after credential rotation',async()=>{
  const settings=env();let calls=0;
  const fetcher:typeof fetch=async()=>{calls++;return calls===1?new Response('',{status:403}):Response.json({items:[]});};
  await expect(readOnshapeLibrary(settings,{},fetcher)).rejects.toThrow('permissions');
  await readOnshapeLibrary(settings,{},fetcher);expect(calls).toBe(2);
  await readOnshapeLibrary({...settings,ONSHAPE_SECRET_KEY:'rotated-synthetic'}, {},fetcher);expect(calls).toBe(3);
 });
 it('allows only admins and GET requests, and supports browsing with no default BOM',async()=>{
  const store=(memoryStore as Function)({workspace:normalizeAssignments({version:1,parts:[],materials:[],students:[]}),revision:1});
  let credentials=0,reads=0;
  const api=(admin:boolean)=>createHostedApi({getUser:async()=>({id:'google:test',email:admin?'admin@team.test':'student@team.test',roles:admin?['admin']:['member']}),getStore:()=>store,getEnv:async()=>({ADMIN_EMAILS:'admin@team.test'}),getOnshapeEnv:async()=>{credentials++;return env();},readLibrary:async()=>{reads++;return {documents:[]};}});
  const path='https://app.test/api/onshape/library';
  expect((await api(false)(new Request(path))).status).toBe(403);expect(credentials).toBe(0);
  expect((await api(true)(new Request(path,{method:'POST',headers:{Origin:'https://app.test'}}))).status).toBe(405);expect(credentials).toBe(0);
  expect((await api(true)(new Request(path))).status).toBe(200);expect(reads).toBe(1);
  const status=await (await api(true)(new Request('https://app.test/api/onshape/status'))).json();
  expect(status.canBrowseLibrary).toBe(true);expect(status.canSelectSource).toBe(true);expect(status.sources).toEqual([]);
 });
});
