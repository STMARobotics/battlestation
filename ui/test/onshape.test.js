import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mapOnshapeBom,mergeOnshapeParts,mergeOnshapeCots,mergeOnshapeBom,resolveBomConflict} from '../src/onshape-import.js';
import {onshapeSettings,onshapeHeaders,readOnshapeParts} from '../../service/src/onshape-api.js';
import {validWorkspace} from '../src/model.js';
const source={origin:'https://cad.onshape.com',documentId:'a'.repeat(24),reference:'w',referenceId:'b'.repeat(24),elementId:'c'.repeat(24),configuration:''};
const sourceUrl=`${source.origin}/documents/${source.documentId}/w/${source.referenceId}/e/${source.elementId}`;
const env={ONSHAPE_ACCESS_KEY:'test-access',ONSHAPE_SECRET_KEY:'test-secret',ONSHAPE_SOURCE_URLS:JSON.stringify([sourceUrl])};
const headers=[{id:'pn',propertyName:'partNumber'},{id:'qty',propertyName:'quantity'},{id:'name',propertyName:'name'},{id:'mat',propertyName:'material'},{id:'excluded',propertyName:'excludeFromBom'}];
const bomRow=(partNumber,partId,quantity,name)=>({itemSource:{documentId:source.documentId,elementId:source.elementId,partId,configuration:'default',viewHref:sourceUrl},headerIdToValue:{pn:partNumber,qty:quantity,name,mat:{displayName:'6061 aluminum'}}});
const rows={type:'flattened',headers,rows:[bomRow('7028-DR-001','JHD',4,'Drive rail'),bomRow('100-OTHER','JHE',2,'Purchased part'),bomRow(null,'JHF',1,'Unnamed part')]};
const empty={version:1,parts:[],materials:[]};
test('manual import collisions can link an existing batch or keep it alongside imported units',()=>{
 const incoming=mapOnshapeBom(rows,source).parts;const initial=mergeOnshapeParts(empty,[{...incoming[0],quantity:1}],()=> 'tracked').workspace;
 delete initial.parts[0].onshape;Object.assign(initial.parts[0],{quantity:4,status:'Cutting',owner:'Alex',completedQty:1,notes:'Keep me'});
 const conflict=mergeOnshapeParts(initial,incoming).conflictDetails[0];assert.ok(conflict);const linked=resolveBomConflict(initial,conflict,'tracked');
 assert.equal(linked.parts.length,4);assert.equal(linked.parts[0].owner,'Alex');assert.equal(linked.parts[0].completedQty,1);assert.equal(linked.parts[0].notes,'Keep me');assert.equal(mergeOnshapeParts(linked,incoming).conflicts.length,0);assert.ok(validWorkspace(linked));
 const separate=resolveBomConflict(initial,conflict);assert.equal(separate.parts.length,5);assert.equal(mergeOnshapeParts(separate,incoming).conflicts.length,0);assert.equal(initial.parts[0].onshape,undefined);
});
test('BOM quantity changes add units and preserve previously finished instances',()=>{
 const incoming=mapOnshapeBom(rows,source).parts;const first=mergeOnshapeParts(empty,incoming).workspace;for(const p of first.parts)Object.assign(p,{status:'Done',completedQty:1,readiness:{drawingReviewed:true,materialReady:true,setupReady:true}});
 const larger=mergeOnshapeParts(first,[{...incoming[0],quantity:6}]);assert.equal(larger.added,2);assert.equal(larger.workspace.parts[0].completedQty,1);assert.equal(larger.workspace.parts[0].status,'Done');assert.equal(larger.workspace.parts[0].readiness.materialReady,true);assert.equal(larger.workspace.parts[4].status,'Not Started');assert.equal(larger.workspace.parts[4].readiness.materialReady,false);
 const smaller=mergeOnshapeParts(first,[{...incoming[0],quantity:2}]);assert.equal(smaller.conflicts.length,0);assert.equal(smaller.workspace.parts.length,4);assert.equal(smaller.workspace.parts.filter(p=>p.sourceMissing).length,2);assert.equal(smaller.workspace.parts.reduce((n,p)=>n+p.completedQty,0),4);
});
test('COTS conflict resolution links order history without placing an order or duplicating next sync',()=>{
 const incoming=mapOnshapeBom(rows,source).cots;const state=mergeOnshapeCots(empty,incoming,()=> 'purchased').workspace;delete state.cots[0].onshape;
 Object.assign(state.cots[0],{ordered:3,received:1,reference:'PO-42',notes:'Keep receipt',url:'https://example.com/product'});
 const detail=mergeOnshapeCots(state,incoming).conflictDetails[0];const linked=resolveBomConflict(state,detail,'purchased');assert.equal(linked.cots.length,1);
 for(const key of ['ordered','received','reference','notes','url'])assert.equal(linked.cots[0][key],state.cots[0][key]);assert.equal(mergeOnshapeCots(linked,incoming).conflicts.length,0);
});
test('shared manufactured numbers keep each CAD identity and its instance progress',()=>{
 const first=mapOnshapeBom(rows,source).parts[0],incoming=[first,{...first,key:'distinct-source',name:'Other CAD part'}];
 const state=mergeOnshapeParts(empty,incoming).workspace;state.parts[0].owner='Alex';state.parts[0].completedQty=1;state.parts[4].owner='Taylor';
 const result=mergeOnshapeParts(state,incoming);assert.equal(result.conflicts.length,0);assert.equal(result.workspace.parts.length,8);assert.equal(result.workspace.parts[0].completedQty,1);assert.equal(result.workspace.parts[4].owner,'Taylor');assert.ok(validWorkspace(result.workspace));
});
test('BOM imports purchased SKUs and standard hardware, skips unidentified custom parts',()=>{
 const data={...rows,headers:[...headers,{id:'vendor',propertyName:'vendor'}],rows:[...rows.rows,bomRow('REV-21-1650','motor',2,'Motor'),{...bomRow(null,'screw',20,'Screw'),itemSource:{...bomRow(null,'screw',20,'Screw').itemSource,isStandardContent:true}}, {...bomRow(null,'vendorpart',3,'Vendor part'),headerIdToValue:{qty:3,name:'Vendor part',vendor:'WestCoast Products'}},bomRow('7028-DR-001','other',1,'Manufactured')]};
 const mapped=mapOnshapeBom(data,source);
 assert.equal(mapped.parts.length,2);assert.equal(mapped.cots.length,4);assert.equal(mapped.ignored,1);
 assert.equal(mapped.cots.find(p=>p.number==='REV-21-1650').vendor,'REV');assert.equal(mapped.cots.find(p=>p.name==='Vendor part').vendor,'WCP');
 assert.equal(mapped.cots.find(p=>p.name==='Screw').quantity,20);
});
test('COTS sync combines repeated vendor SKUs and preserves purchasing progress and supplier edits',()=>{
 const mapped=mapOnshapeBom({...rows,rows:[bomRow('WCP-0001','a',2,'Gear'),bomRow('WCP-0001','b',4,'Gear')]},source);
 assert.equal(mapped.cots.length,1);assert.equal(mapped.cots[0].quantity,6);
 const first=mergeOnshapeCots(empty,mapped.cots,()=> 'cots-id');assert.equal(first.added,1);assert.ok(validWorkspace(first.workspace));
 Object.assign(first.workspace.cots[0],{ordered:5,received:2,vendor:'Supplier correction',url:'https://wcproducts.com/products/gear',eta:'2027-01-10',reference:'PO1',notes:'Keep this'});
 const repeated=mergeOnshapeCots(first.workspace,mapped.cots);assert.equal(repeated.unchanged,1);assert.equal(repeated.added,0);
 const changed=mergeOnshapeCots(first.workspace,[{...mapped.cots[0],quantity:3,name:'Updated gear'}]);assert.equal(changed.updated,1);assert.equal(changed.workspace.cots[0].needed,3);
 for(const k of ['id','ordered','received','vendor','url','eta','reference','notes'])assert.equal(changed.workspace.cots[0][k],first.workspace.cots[0][k]);
 assert.ok(validWorkspace(changed.workspace));assert.equal(first.workspace.cots[0].needed,6);
 const manual=structuredClone(first.workspace);delete manual.cots[0].onshape;manual.cots[0].vendor='WCP';assert.equal(mergeOnshapeCots(manual,mapped.cots).conflicts.length,1);
});
test('combined BOM sync is repeatable and validates both groups before saving',()=>{
 let id=0;const mapped=mapOnshapeBom(rows,source);const result=mergeOnshapeBom(empty,mapped,()=>String(++id));assert.equal(result.manufactured.added,4);assert.equal(result.purchased.added,1);assert.ok(validWorkspace(result.workspace));
 assert.equal(mergeOnshapeBom(result.workspace,mapped).added,0);
 assert.throws(()=>mergeOnshapeBom(empty,{...mapped,cots:[{...mapped.cots[0],quantity:-1}]}));assert.deepEqual(empty,{version:1,parts:[],materials:[]});
});
test('placeholder SKUs never combine unrelated purchased items and migrate previous links',()=>{
 const data={...rows,headers:[...headers,{id:'vendor',propertyName:'vendor'}],rows:['a','b'].map((id,n)=>({...bomRow('N/A',id,n+1,'Purchased '+id),headerIdToValue:{pn:'N/A',qty:n+1,name:'Purchased '+id,vendor:'WCP'}}))};
 const mapped=mapOnshapeBom(data,source);assert.equal(mapped.cots.length,2);assert.equal(mapped.cots[0].quantity,1);
 const legacyKey=JSON.stringify(['bom-cots',source.origin,source.documentId,source.reference,source.referenceId,source.elementId,'','WCP','N/A']);
 const legacy=mergeOnshapeCots(empty,[{...mapped.cots[0],key:legacyKey}],()=> 'old').workspace;legacy.cots[0].ordered=5;
 let id=0;const result=mergeOnshapeCots(legacy,mapped.cots,()=> 'new'+ ++id);assert.equal(result.workspace.cots.length,2);assert.equal(result.updated,1);assert.equal(result.workspace.cots[0].ordered,5);
 assert.equal(mergeOnshapeCots(result.workspace,mapped.cots).added,0);
 const noDetails=mapOnshapeBom({...data,rows:[{...data.rows[0],headerIdToValue:{pn:'null',qty:1,vendor:'N/A'}}]},source);assert.equal(noDetails.cots.length,0);
});
test('only explicit 7028 part numbers import as valid unassigned one-unit instances',()=>{const mapped=mapOnshapeBom(rows,source);assert.equal(mapped.ignored,1);assert.equal(mapped.parts.length,1);const result=mergeOnshapeParts(empty,mapped.parts);assert.equal(result.added,4);assert.equal(result.workspace.parts[0].owner,'');assert.equal(result.workspace.parts[0].assignedTo,'');assert.equal(result.workspace.parts[0].quantity,1);assert.equal(result.workspace.parts[0].name,'Drive rail (A)');assert.equal(result.workspace.parts[3].name,'Drive rail (D)');assert.ok(result.workspace.parts.every(p=>p.number==='7028-DR-001'));assert.equal(result.workspace.parts[0].status,'Not Started');assert.equal(validWorkspace(result.workspace),true);});
test('repeat sync is idempotent and CAD updates preserve each unit’s manufacturing data',()=>{const mapped=mapOnshapeBom(rows,source);const first=mergeOnshapeParts(empty,mapped.parts);const part=first.workspace.parts[0];Object.assign(part,{owner:'Jordan',assignedTo:'Alex',status:'Cutting',blocked:true,notes:'Wait for stock',process:'Mill',subsystem:'Drive',due:'2027-01-10'});const repeated=mergeOnshapeParts(first.workspace,mapped.parts);assert.equal(repeated.unchanged,4);assert.equal(repeated.added,0);const changed=mergeOnshapeParts(first.workspace,[{...mapped.parts[0],name:'Updated rail',number:'7028-DR-002',quantity:8}]);assert.equal(changed.updated,4);assert.equal(changed.added,4);assert.equal(changed.workspace.parts[0].quantity,1);for(const k of ['owner','assignedTo','status','blocked','notes','process','subsystem','due'])assert.equal(changed.workspace.parts[0][k],part[k]);assert.equal(changed.workspace.parts[0].name,'Updated rail (A)');assert.equal(first.workspace.parts[0].name,'Drive rail (A)');});
test('manual collisions need a choice while distinct CAD identities get separate instance sets',()=>{const mapped=mapOnshapeBom(rows,source);const manual=mergeOnshapeParts(empty,[{...mapped.parts[0],quantity:1}]).workspace;delete manual.parts[0].onshape;const skipped=mergeOnshapeParts(manual,mapped.parts);assert.equal(skipped.added,0);assert.deepEqual(skipped.conflicts,['7028-DR-001']);const incoming=[mapped.parts[0],{...mapped.parts[0],key:'another-part'}];const separate=mergeOnshapeParts(empty,incoming);assert.equal(separate.added,8);assert.equal(separate.conflicts.length,0);assert.deepEqual(separate.sharedNumbers,['7028-DR-001']);assert.equal(mergeOnshapeParts(separate.workspace,incoming).added,0);assert.equal(mergeOnshapeParts(empty,[mapped.parts[0],mapped.parts[0]]).added,4);});

test('malformed responses and non-Onshape links are rejected',()=>{assert.throws(()=>mapOnshapeBom({},source));assert.throws(()=>mapOnshapeBom({...rows,type:'indented'},source));const mapped=mapOnshapeBom(rows,source);assert.throws(()=>mergeOnshapeParts(empty,[{...mapped.parts[0],cad:'https://example.com'}]));});
test('configuration rejects arbitrary hosts and limits source scope',()=>{assert.equal(onshapeSettings({}).configured,false);assert.equal(onshapeSettings(env).sources.length,1);for(const value of ['https://example.com/documents/'+source.documentId+'/w/'+source.referenceId,sourceUrl.replace('https:','http:'),'https://cad.onshape.com/api/documents'])assert.throws(()=>onshapeSettings({...env,ONSHAPE_SOURCE_URLS:JSON.stringify([value])}));assert.throws(()=>onshapeSettings({...env,ONSHAPE_BASE_URL:'https://example.com'}));});
test('Onshape signature matches official lowercase HMAC format including query',async()=>{const url=new URL('https://cad.onshape.com/api/v16/parts?includePropertyDefaults=true');const date='Fri, 13 Nov 2026 06:00:00 GMT',nonce='abcdefghijklmnop12345678';const headers=await onshapeHeaders(url,env,{date,nonce});const message=['get',nonce,date,'application/json',url.pathname,url.search.slice(1),''].join('\n').toLowerCase();const expected=createHmac('sha256',env.ONSHAPE_SECRET_KEY).update(message).digest('base64');assert.equal(headers.Authorization,`On test-access:HmacSHA256:${expected}`);assert.equal(headers['On-Nonce'],nonce);});
test('API reader uses the approved BOM and exact part appearance GET targets',async()=>{let calls=0;const result=await readOnshapeParts(env,async(url,options)=>{calls++;assert.equal(url.origin,'https://cad.onshape.com');assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert.match(options.headers.Authorization,/^On test-access:HmacSHA256:/);if(url.pathname.endsWith('/bom')){assert.match(url.pathname,/\/api\/v16\/assemblies\/d\/.+\/bom$/);assert.equal(url.searchParams.get('generateIfAbsent'),'false');assert.equal(url.searchParams.get('indented'),'false');assert.equal(url.searchParams.get('includeExcluded'),'false');return Response.json(rows);}assert.equal(url.pathname,'/api/v16/metadata/d/'+source.documentId+'/w/'+source.referenceId+'/e/'+source.elementId+'/p/JHD');return Response.json({properties:[{name:'Appearance',value:{color:{red:255,green:224,blue:130},opacity:255}}]});});assert.equal(calls,2);assert.equal(result.parts.length,1);assert.equal(result.parts[0].color,'#ffd400');assert.equal(result.parts[0].colorHex,'#ffe082');assert.equal(result.ignored,1);});
test('API failures never import partial results or expose credentials',async()=>{for(const status of [401,403,429,500,307])await assert.rejects(()=>readOnshapeParts(env,async()=>new Response('sensitive upstream body',{status})),err=>!err.message.includes('sensitive')&&!err.message.includes('test-secret'));await assert.rejects(()=>readOnshapeParts(env,async()=>Response.json({unexpected:true})));await assert.rejects(()=>readOnshapeParts({},()=>{throw Error('must not fetch');}),/not connected/);});
test('BOM-only source requires an assembly element and never falls back to document scanning',async()=>{assert.throws(()=>onshapeSettings({...env,ONSHAPE_SOURCE_URLS:JSON.stringify([sourceUrl.replace('/e/'+source.elementId,'')])}));let calls=0;await assert.rejects(()=>readOnshapeParts(env,async(url,options)=>{calls++;assert.equal(options.method,'GET');assert.ok(url.pathname.endsWith('/bom'));assert.equal(url.searchParams.get('generateIfAbsent'),'false');return new Response('No existing BOM',{status:404});}));assert.equal(calls,1);});
test('BOM parser excludes subassembly and excluded rows, rejects invalid quantities',()=>{const data={...rows,rows:[bomRow('7028-assembly',undefined,1,'Assembly'),{...bomRow('7028-excluded','P1',1,'Excluded'),excluded:true},{...bomRow('7028-hidden','P2',1,'Hidden'),headerIdToValue:{pn:'7028-hidden',qty:1,excluded:true}}]};assert.equal(mapOnshapeBom(data,source).parts.length,0);for(const qty of [0,-1,1.5,'bad'])assert.throws(()=>mapOnshapeBom({...rows,rows:[bomRow('7028-bad','P3',qty,'Bad')]},source));});
