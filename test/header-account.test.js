import test from 'node:test';
import assert from 'node:assert/strict';
import {mountHeaderAccount,updateAccountName} from '../dist/header-account.js';

function shell(){
 const actions={children:[{id:'shop'},{id:'add-prototype'},{id:'add-design'}],insertBefore(child,before){this.children.splice(this.children.indexOf(before),0,child);}},account={children:[],append(child){this.children.push(child);}};
 actions.children.push(account);
 return {actions,account,root:{createElement(){return {};},querySelector(selector){return selector==='.header-account-actions'?account:selector==='.header-buttons'?actions:null;}}};
}

test('signed-in account control lives last in the persistent header and retains the sign-out action',async()=>{
 const s=shell();let signedOut=0;
 const button=mountHeaderAccount({root:s.root,current:{id:'user',name:'Sample Coach'},session:{isAdmin:true},onSignOut:async()=>{signedOut++;}});
 assert.equal(s.actions.children.at(-1),s.account);assert.equal(s.account.children.length,2);assert.equal(s.account.children[0].textContent,'Sample Coach');assert.equal(s.account.children.at(-1),button);assert.equal(button.textContent,'Sign out');assert.equal(button.id,'header-auth-button');await button.onclick();assert.equal(signedOut,1);
});

test('members have only Sign out, including signed-in accounts with public viewing access',()=>{
 for(const publicView of [false,true]){
  const s=shell();let signOuts=0;
  const button=mountHeaderAccount({root:s.root,current:{id:'member'},session:{isAdmin:false,publicView},onSignIn:()=>assert.fail('Already signed in'),onSignOut:()=>signOuts++});
  assert.equal(button.textContent,'Sign out');assert.equal(s.actions.children.at(-1),s.account);assert.equal(s.actions.children.length,4);assert.equal(s.account.children.length,2);assert.equal(s.account.children.at(-1),button);button.onclick();assert.equal(signOuts,1);
 }
});
test('the linked student name appears in both headers and guests are never labeled as a student without an email',()=>{
 const header={textContent:'student@team.test'},shop={textContent:''},root={querySelector:s=>s==='#header-account-name'?header:shop};
 const workspace={students:[{name:'No account',active:true},{name:'Sample Student',email:'student@team.test',active:true}]};
 updateAccountName(workspace,{email:'STUDENT@team.test'},root);assert.equal(header.textContent,'Sample Student');assert.equal(shop.textContent,'Sample Student');
 header.textContent='';updateAccountName(workspace,null,root);assert.equal(shop.textContent,'');assert.equal(shop.hidden,true);
});

test('guests retain a persistent Sign in action and never get a misleading Sign out button',()=>{
 const s=shell();let signIns=0;
 const button=mountHeaderAccount({root:s.root,current:null,session:{isAdmin:false,publicView:true},onSignIn:()=>signIns++,onAdminSignIn:()=>{},onSignOut:()=>assert.fail('Guest cannot sign out')});
 assert.equal(button.textContent,'Sign in');button.onclick();assert.equal(signIns,1);assert.equal(s.actions.children.at(-1),s.account);assert.equal(s.actions.children.length,4);assert.deepEqual(s.account.children,[button]);
});
