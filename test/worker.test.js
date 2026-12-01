import test from 'node:test';
import assert from 'node:assert/strict';
import {localDatabase} from '../scripts/local-database.mjs';
import {makeDemo} from '../dist/model.js';
import {moveSnapshot} from '../dist/stage-requests.js';
await import('../scripts/build-worker.mjs');
const {default:worker}=await import('../dist/server/index.js');

test('built Worker includes scrap handlers and the consolidated review browser module',async()=>{
 assert.equal((await worker.fetch(new Request('https://workshop.example/move-review.js'),{})).status,200);
 const env={DB:localDatabase(),ADMIN_EMAILS:'admin@team.test'},origin='https://workshop.example';
 const headers={'Content-Type':'application/json',Origin:origin,'oai-authenticated-user-id':'admin','oai-authenticated-user-email':'admin@team.test'};
 const call=(path,body,method='POST')=>worker.fetch(new Request(origin+path,{method,headers,body:JSON.stringify(body)}),env);
 const workspace=makeDemo();
 workspace.parts=[{...workspace.parts[0],status:'Not Started',assignedTo:'Alex',owner:'Alex',quantity:1,completedQty:0,scrapQty:0}];
 workspace.students=[{id:'alex',name:'Alex',active:true}];
 let response=await call('/api/workspace',{workspace,baseRevision:0},'PUT');assert.equal(response.status,200,await response.clone().text());
 let saved=await response.json(),part=saved.workspace.parts[0];
 response=await call('/api/scrap',{id:part.id,snapshot:moveSnapshot(part),baseRevision:saved.revision});assert.equal(response.status,200,await response.clone().text());
 saved=await response.json();part=saved.workspace.parts[0];const event=part.scrapEvents.at(-1);
 assert.equal(event.quantity,1);assert.ok(!event.acknowledgedAt);
 response=await call('/api/scrap/acknowledge',{id:part.id,eventId:event.id,baseRevision:saved.revision});assert.equal(response.status,200,await response.clone().text());
 saved=await response.json();assert.ok(saved.workspace.parts[0].scrapEvents.at(-1).acknowledgedAt);
});

test('built Worker serves Design assets and persists design cards with admin-only writes',async()=>{
 for(const file of ['design.js','design-model.js','prototypes.css'])assert.equal((await worker.fetch(new Request('https://workshop.example/'+file),{})).status,200);
 const env={DB:localDatabase(),ADMIN_EMAILS:'admin@team.test'},headers={'Content-Type':'application/json','oai-authenticated-user-id':'admin','oai-authenticated-user-email':'admin@team.test'};
 const workspace={version:1,parts:[],materials:[],designs:[{id:'shooter',name:'Shooter',cad:'https://cad.onshape.com/documents/example',responsibleId:'',reviewNotes:'Review side plates.',lastReview:'2026-11-30'}]};
 const response=await worker.fetch(new Request('https://workshop.example/api/workspace',{method:'PUT',headers,body:JSON.stringify({workspace,baseRevision:0})}),env);assert.equal(response.status,200);const saved=await response.json();assert.equal(saved.workspace.designs[0].reviewNotes,'Review side plates.');
 saved.workspace.designs[0].reviewNotes='Unauthorized edit';const memberHeaders={...headers,'oai-authenticated-user-id':'member','oai-authenticated-user-email':'member@team.test'};
 assert.equal((await worker.fetch(new Request('https://workshop.example/api/workspace',{method:'PUT',headers:memberHeaders,body:JSON.stringify({workspace:saved.workspace,baseRevision:1})}),env)).status,403);
});
test('built Worker serves the app and all essential browser modules',async()=>{for(const pathname of ['/','/app.js','/model.js','/part-colors.js','/shop.js','/styles.css','/onshape-ui.js','/onshape-import.js','/register.js','/cots.js','/cots-model.js','/wcp-cart.js','/wcp-catalog.js','/manufacturing.js','/workspace-cleanup.js','/projects.js','/shared-workspace.js','/workflow.js']){const response=await worker.fetch(new Request('https://workshop.example'+pathname),{});assert.equal(response.status,200,pathname);assert.ok((await response.text()).length>100);}assert.equal((await worker.fetch(new Request('https://workshop.example/missing'),{})).status,404);});
test('unconfigured API is explicit, performs no import, and leaks no runtime secret',async()=>{const status=await worker.fetch(new Request('https://workshop.example/api/onshape/status'),{});assert.equal(status.status,200);const data=await status.json();assert.equal(data.configured,false);assert.equal(data.missing.length,3);const parts=await worker.fetch(new Request('https://workshop.example/api/onshape/parts'),{});assert.equal(parts.status,502);assert.match((await parts.json()).error,/not connected/);const configuredStatus=await worker.fetch(new Request('https://workshop.example/api/onshape/status'),{ONSHAPE_ACCESS_KEY:'private-access',ONSHAPE_SECRET_KEY:'private-secret'});const body=await configuredStatus.text();assert.ok(!body.includes('private-access')&&!body.includes('private-secret'));});
test('Onshape API accepts read-only GET and no credential-writing endpoint',async()=>{const response=await worker.fetch(new Request('https://workshop.example/api/onshape/parts',{method:'POST'}),{});assert.equal(response.status,405);assert.equal((await worker.fetch(new Request('https://workshop.example/api/onshape/keys'),{})).status,404);});
