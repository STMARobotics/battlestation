import test from 'node:test';
import assert from 'node:assert/strict';
import {shopBoard} from '../dist/shop.js';
import {studentForMove} from '../dist/stage-requests.js';
import {batchMoveButton} from '../dist/machine-ui.js';
import {makeDemo,normalizeAssignments} from '../dist/model.js';
test('ordinary board exposes only own moves; shared shop controls retain the assigned student and never appear for public viewers',()=>{
 const p={...makeDemo().parts[0],id:'part',status:'Not Started',assignedTo:'Alex',owner:''},alex={id:'a',name:'Alex',email:'alex@test',active:true},beth={id:'b',name:'Beth',email:'beth@test',active:true},w={students:[alex,beth]};
 assert.doesNotMatch(shopBoard([p],String,{student:beth}),/data-drag-handle|data-status=/);
 assert.match(shopBoard([p],String,{student:beth,sharedShop:true}),/data-drag-handle/);
 assert.match(shopBoard([p],String,{isAdmin:true}),/data-drag-handle/);
 assert.doesNotMatch(shopBoard([p],String),/data-drag-handle/);
 assert.equal(studentForMove(w,p,{email:beth.email}),undefined);assert.equal(studentForMove(w,p,{email:beth.email},true),alex);
 assert.equal(studentForMove(w,{...p,assignedTo:''},{email:beth.email}),beth);
 assert.equal(studentForMove(w,{...p,assignedTo:'Removed'},{email:beth.email},true),undefined);
});
test('another operator’s batch advance control appears only in shop mode or for admins',()=>{
 const p={...makeDemo().parts[0],id:'part',projectId:'robot-1',status:'Not Started',completedQty:0,quantity:1,assignedTo:'Alex',owner:'',readiness:{drawingReviewed:true,materialReady:true},process:'CNC Router',material:'Aluminum',stockThickness:'1/8 in'},batch={id:'batch',name:'Router batch',partIds:['part'],operatorId:'a',process:'CNC Router',material:p.material,stockThickness:p.stockThickness,createdBy:'alex@test',createdAt:new Date().toISOString()};
 const w=normalizeAssignments({version:1,demo:false,parts:[p],cots:[],materials:[],machineBatches:[batch],students:[{id:'a',name:'Alex',email:'alex@test',active:true},{id:'b',name:'Beth',email:'beth@test',active:true}]});
 assert.equal(batchMoveButton(w,batch,false,w.students[1]),'');assert.match(batchMoveButton(w,batch,false,w.students[1],true),/data-machine-move/);assert.match(batchMoveButton(w,batch,true,null),/data-machine-move/);
});
