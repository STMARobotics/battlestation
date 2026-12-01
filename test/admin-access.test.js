import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostedApi,publicBoard} from '../server/hosted-api.js';
import {localDatabase} from '../scripts/local-database.mjs';
import {normalizeAssignments} from '../dist/model.js';

const origin='https://app.test';
const req=(path,method='GET',body,extra={})=>new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...extra},...(body?{body:JSON.stringify(body)}:{})});
async function setup(){
 const db=localDatabase(),env={ADMIN_EMAILS:'owner@team.test,initial@team.test',ALLOWED_DOMAIN:'team.test'};
 let identity={id:'verified',email:'owner@team.test',roles:[]};
 const api=createHostedApi({getUser:async()=>identity,getWorkspaceDatabase:()=>db,getEnv:()=>env});
 const w=normalizeAssignments({version:1,demo:false,parts:[],cots:[],materials:[]});
 assert.equal((await api(req('/api/workspace','PUT',{workspace:w,baseRevision:0}))).status,200);
 return {api,db,env,as(email,roles=[]){identity=email?{id:'verified:'+email,email,roles}:null;},async grant(email,baseRevision=1,action='grant'){return api(req('/api/admin-access','POST',{email,action,baseRevision}));}};
}
test('one verified sign-in gains admin permissions only after the first admin assigns them; removal takes effect on the next request',async()=>{
 const s=await setup();s.as('new@team.test');assert.equal((await(await s.api(req('/api/session'))).json()).isAdmin,false);
 s.as('owner@team.test');let r=await s.grant('NEW@team.test');assert.equal(r.status,200);assert.equal((await r.json()).revision,2);
 s.as('new@team.test');assert.equal((await(await s.api(req('/api/session'))).json()).isAdmin,true);
 const list=await(await s.api(req('/api/admin-access'))).json();assert.equal(list.canManage,false);
 assert.equal((await s.grant('other@team.test',2)).status,403);
 s.as('owner@team.test');r=await s.grant('new@team.test',2,'revoke');assert.equal(r.status,200);
 s.as('new@team.test');assert.equal((await(await s.api(req('/api/session'))).json()).isAdmin,false);
 const saved=await s.db.prepare('SELECT state_json, revision FROM workspace_state WHERE id = ?').bind('team').first();
 assert.deepEqual(JSON.parse(saved.state_json).adminAccess.history.map(h=>h.action),['grant','revoke']);
});
test('members, extra initial admins, spoofed headers and cross-origin requests cannot assign admins',async()=>{
 const s=await setup();
 for(const email of ['student@team.test','initial@team.test']){s.as(email,['member']);assert.equal((await s.grant('attacker@team.test')).status,403);}
 s.as('student@team.test',['member']);assert.equal((await s.api(req('/api/admin-access','POST',{email:'student@team.test',action:'grant',baseRevision:1},{'oai-authenticated-user-email':'owner@team.test'}))).status,403);
 s.as('owner@team.test');assert.equal((await s.api(req('/api/admin-access','POST',{email:'new@team.test',action:'grant',baseRevision:1},{Origin:'https://evil.test'}))).status,403);
 assert.equal((await s.grant('owner@team.test',1,'revoke')).status,400);
 assert.equal((await s.grant('external@gmail.com')).status,400);
 assert.equal((await s.grant('bad email')).status,400);
 assert.equal((await s.grant('new@team.test',0)).status,409);
});
test('workspace saves and backup restores preserve permissions; students and public responses do not contain the admin list',async()=>{
 const s=await setup();await s.grant('new@team.test');
 let saved=await(await s.api(req('/api/workspace'))).json();
 const altered={...saved.workspace,adminAccess:{emails:['attacker@team.test']}};
 assert.equal((await s.api(req('/api/workspace','PUT',{workspace:altered,baseRevision:2}))).status,403);
 const backup={...saved.workspace,adminAccess:{emails:['old-admin@team.test']}};
 assert.equal((await s.api(req('/api/workspace','PUT',{workspace:backup,action:'restore',baseRevision:2}))).status,200);
 saved=await(await s.api(req('/api/workspace'))).json();assert.deepEqual(saved.workspace.adminAccess.emails,['new@team.test']);
 assert.equal(publicBoard(saved.workspace).adminAccess,undefined);
 s.as('student@team.test',['member']);const member=await(await s.api(req('/api/workspace'))).json();assert.equal(member.workspace.adminAccess,undefined);
 assert.equal((await s.api(req('/api/workspace','PUT',{workspace:{...member.workspace,adminAccess:{emails:['student@team.test']}},baseRevision:3}))).status,403);
 assert.equal((await s.api(req('/api/workspace','PUT',{workspace:member.workspace,baseRevision:3}))).status,200);
 s.as(null);const publicData=await(await s.api(req('/api/workspace'))).json();assert.equal(publicData.workspace.adminAccess,undefined);assert.doesNotMatch(JSON.stringify(publicData),/owner@team|new@team/);
});
test('an unconfigured first admin is never claimed by the first Google user',async()=>{
 const s=await setup();s.env.ADMIN_EMAILS='';s.as('first@team.test',['member']);assert.equal((await s.grant('first@team.test')).status,403);
 assert.equal((await(await s.api(req('/api/session'))).json()).isAdmin,false);
});
test('concurrent assignments cannot overwrite each other or cross deployment storage',async()=>{
 const s=await setup(),other=await setup();
 const results=await Promise.all([s.grant('first@team.test'),s.grant('second@team.test')]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const list=await(await s.api(req('/api/admin-access'))).json();assert.equal(list.accounts.length,3);
 const isolated=await(await other.api(req('/api/admin-access'))).json();assert.equal(isolated.accounts.length,2);
});
