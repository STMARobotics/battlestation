import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeOnshapeImportProject} from '../src/onshape-import.js';
import {normalizeAssignments,validWorkspace} from '../src/model.js';

const source=(doc='a')=>JSON.stringify(['https://cad.onshape.com',doc.repeat(24),'w','b'.repeat(24),'c'.repeat(24),'']);
const incoming=(doc='a')=>({parts:[{key:JSON.stringify(['bom',...JSON.parse(source(doc)),'d'.repeat(24),'e'.repeat(24),'part','']),name:'Side plate',number:'7028-26-2-1004',material:'Aluminum',cad:'https://cad.onshape.com/documents/'+doc.repeat(24)+'/w/'+'b'.repeat(24)+'/e/'+'c'.repeat(24),quantity:1}],cots:[{key:'cots-'+doc,name:'Bearing',number:'WCP-001',vendor:'WCP',quantity:2}],sourceKeys:[source(doc)]});
test('each import chooses its own project without changing another project or the old global destination',()=>{
 let id=0;const ids=()=>String(++id),initial=normalizeAssignments({version:1,parts:[],materials:[],students:[],onshapeProjectId:'robot-1'});
 const first=mergeOnshapeImportProject(initial,incoming(),'robot-2',ids).workspace;
 assert.equal(first.parts[0].projectId,'robot-2');assert.equal(first.cots[0].projectId,'robot-2');assert.equal(first.onshapeProjectId,'robot-1');
 first.parts[0].notes='Keep production notes';first.cots[0].ordered=2;
 const saved=structuredClone(first);
 const second=mergeOnshapeImportProject(first,incoming('f'),'robot-cart',ids).workspace;
 assert.deepEqual(second.parts.filter(p=>p.projectId==='robot-2'),saved.parts);assert.deepEqual(second.cots.filter(p=>p.projectId==='robot-2'),saved.cots);
 const third=mergeOnshapeImportProject(second,incoming(),'robot-1',ids).workspace;
 assert.equal(third.parts.filter(p=>p.projectId==='robot-1').length,1);assert.equal(third.parts.filter(p=>p.projectId==='robot-2').length,1);
 assert.equal(validWorkspace(third),true);
 const repeat=mergeOnshapeImportProject(third,incoming(),'robot-2',ids);
 assert.equal(repeat.added,0);assert.equal(repeat.workspace.parts.find(p=>p.projectId==='robot-2').notes,'Keep production notes');
});
test('archived or removed destinations never fall back to another project',()=>{
 const w=normalizeAssignments({version:1,parts:[],materials:[],students:[]});w.projects.find(p=>p.id==='robot-2').archived=true;
 for(const id of ['robot-2','removed',''])assert.throws(()=>mergeOnshapeImportProject(w,incoming(),id),/destination project/);
 assert.equal(w.parts.length,0);
});

test('multiple documents can feed one project without marking another document missing',()=>{
 let id=0;const ids=()=>String(++id),initial=normalizeAssignments({version:1,parts:[],materials:[],students:[]});
 const first=mergeOnshapeImportProject(initial,{...incoming(),subsystemRules:{'1':'Chassis'}},'robot-2',ids).workspace;
 const original=structuredClone(first.parts[0]);
 const second=mergeOnshapeImportProject(first,{...incoming('f'),subsystemRules:{'1':'Chassis'}},'robot-2',ids).workspace;
 assert.equal(second.parts.length,2);assert.equal(second.cots.length,2);
 assert.deepEqual(second.parts.find(p=>p.id===original.id),original);
 assert.ok(second.parts.every(p=>!p.sourceMissing&&p.projectId==='robot-2'&&p.subsystem==='Chassis'));
 assert.deepEqual(second.subsystemRules,{'robot-2':{'1':'Chassis'}});
 assert.equal(validWorkspace(second),true);
});
