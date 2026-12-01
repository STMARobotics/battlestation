import test from 'node:test';
import assert from 'node:assert/strict';
import {mountHeaderAccount} from '../dist/header-account.js';

function shell(){
 const actions={children:[{id:'shop'},{id:'add-prototype'},{id:'add-design'}],insertBefore(child,before){this.children.splice(this.children.indexOf(before),0,child);}},account={children:[],append(child){this.children.push(child);}};
 actions.children.push(account);
 return {actions,account,root:{createElement(){return {};},querySelector(selector){return selector==='.header-account-actions'?account:selector==='.header-buttons'?actions:null;}}};
}

test('signed-in account control lives last in the persistent header and retains the sign-out action',async()=>{
 const s=shell();let signedOut=0;
 const button=mountHeaderAccount({root:s.root,current:{id:'user'},session:{isAdmin:true},onSignOut:async()=>{signedOut++;}});
 assert.equal(s.actions.children.at(-1),s.account);assert.deepEqual(s.account.children,[button]);assert.equal(button.textContent,'Sign out');assert.equal(button.id,'header-auth-button');await button.onclick();assert.equal(signedOut,1);
});

test('member Admin login stays before Sign out, including signed-in accounts with public viewing access',()=>{
 for(const publicView of [false,true]){
  const s=shell();let adminLogins=0,signIns=0;
  const button=mountHeaderAccount({root:s.root,current:{id:'member'},session:{isAdmin:false,publicView},onSignIn:()=>signIns++,onAdminSignIn:()=>adminLogins++,onSignOut:()=>{}});
  assert.equal(button.textContent,'Sign out');assert.equal(s.actions.children.at(-1),s.account);assert.equal(s.actions.children.at(-2).textContent,'Admin login');s.actions.children.at(-2).onclick();assert.equal(adminLogins,1);assert.equal(signIns,0);
 }
});

test('guests retain a persistent Sign in action and never get a misleading Sign out button',()=>{
 const s=shell();let signIns=0;
 const button=mountHeaderAccount({root:s.root,current:null,session:{isAdmin:false,publicView:true},onSignIn:()=>signIns++,onAdminSignIn:()=>{},onSignOut:()=>assert.fail('Guest cannot sign out')});
 assert.equal(button.textContent,'Sign in');button.onclick();assert.equal(signIns,1);assert.equal(s.actions.children.at(-1),s.account);
});
