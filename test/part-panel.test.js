import test from 'node:test';
import assert from 'node:assert/strict';
import {partDetailsFields,readPartDetails,partCadLink} from '../dist/part-panel.js';
import {makeDemo,validWorkspace} from '../dist/model.js';
const workspace=makeDemo(),part=workspace.parts[0];
const students=[{id:'alex',name:'Alex',active:true},{id:'sam',name:'Sam',active:false}];
const form=patch=>({elements:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,{value:String(v)}]))});

test('CAD action exposes a clickable drawing with safe new-tab behavior and no unsafe or empty links',()=>{
 const html=partCadLink({cad:'https://cad.onshape.com/documents/example?x=1&y=2'});
 assert.match(html,/Open CAD/);assert.match(html,/href="https:\/\/cad.onshape.com\/documents\/example\?x=1&amp;y=2"/);assert.match(html,/target="_blank" rel="noopener noreferrer"/);
 for(const cad of ['',undefined,'javascript:alert(1)','data:text/html,test','relative/link','https://user:secret@example.test'])assert.equal(partCadLink({cad}),'');
 assert.match(partCadLink({cad:'http://example.test/drawing'}),/href="http:/);
});

test('the compact part panel exposes priority and CAD directly without quantity inputs or More part details',()=>{
 const html=partDetailsFields(part,students,true);
 for(const field of ['name','number','subsystem','material','process','assignedTo','status','color','cad','due','priority'])assert.ok(html.includes('name="'+field+'"'),field);
 assert.doesNotMatch(html,/name="(?:quantity|completedQty)"|More part details|<details/);
 const escaped=partDetailsFields({...part,name:'<script>alert(1)</script>'},students,true);assert.ok(!escaped.includes('<script>'));
});

test('editing the compact fields preserves required quantity and recorded production counts',()=>{
 const before={...part,quantity:5,completedQty:2,owner:'Alex',assignedTo:'Alex',onshape:{key:'cad-identity'}};
 const changed=readPartDetails(form({priority:'High',quantity:99,completedQty:99,cad:'https://cad.onshape.com/'}),before,students);
 assert.equal(changed.priority,'High');assert.equal(changed.quantity,5);assert.equal(changed.completedQty,2);assert.equal(changed.owner,'Alex');assert.equal(changed.assignedTo,'Alex');assert.deepEqual(changed.onshape,before.onshape);
});
test('members and historical cards receive the part information without admin metadata controls',()=>{
 const html=partDetailsFields(part,students,false);
 assert.ok(html.includes(part.number));assert.ok(html.includes(part.material));assert.ok(!html.includes('<input'));assert.ok(!html.includes('<select'));
});
test('combined detail edits retain identity, source, completed work and history',()=>{
 const before={...part,onshape:{key:'same-cad'},history:[{at:'2026-11-30T12:00:00Z',worker:'Alex',label:'Cut'}]};
 const changed=readPartDetails(form({name:'Updated rail',subsystem:' drivetrain ',process:'Mill',assignedTo:'Alex',quantity:part.quantity,completedQty:part.completedQty}),before,students,workspace.parts);
 assert.equal(changed.name,'Updated rail');assert.equal(changed.subsystem,'Drivetrain');assert.equal(changed.process,'Mill');assert.equal(changed.id,before.id);assert.deepEqual(changed.onshape,before.onshape);assert.deepEqual(changed.history,before.history);assert.equal(changed.status,before.status);
 assert.ok(validWorkspace({...workspace,parts:workspace.parts.map(p=>p.id===changed.id?changed:p)}));
 assert.throws(()=>readPartDetails(form({assignedTo:'Sam'}),before,students),/active student/);
 assert.throws(()=>readPartDetails(form({assignedTo:'Unknown'}),before,students),/active student/);
});
