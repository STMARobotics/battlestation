import test from 'node:test';
import assert from 'node:assert/strict';
import {partDetailsFields,readPartDetails} from '../dist/part-panel.js';
import {makeDemo,validWorkspace} from '../dist/model.js';
const workspace=makeDemo(),part=workspace.parts[0];
const students=[{id:'alex',name:'Alex',active:true},{id:'sam',name:'Sam',active:false}];
const form=patch=>({elements:Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,{value:String(v)}]))});

test('the part panel includes admin editing directly, with no separate edit-details step',()=>{
 const html=partDetailsFields(part,students,true);
 for(const field of ['name','number','subsystem','material','process','assignedTo','status','color','quantity','completedQty','cad','due','priority'])assert.ok(html.includes('name="'+field+'"'),field);
 assert.ok(html.includes('More part details'));assert.ok(!html.includes('Edit part details'));
 const escaped=partDetailsFields({...part,name:'<script>alert(1)</script>'},students,true);assert.ok(!escaped.includes('<script>'));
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
