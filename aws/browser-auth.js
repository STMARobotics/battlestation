import {awsFetch} from './browser-transport.js';
window.fetch=awsFetch(window.fetch.bind(window),location.origin);
const root=document.createElement('main');
root.className='auth-screen';root.innerHTML='<section class="auth-card"><span class="team-number">7028</span><h1>Manufacturing</h1><p role="status">Loading the board…</p></section>';
document.body.replaceChildren(root);
const signIn=(admin=false)=>location.assign('/api/auth/start'+(admin?'?admin=1':''));
async function start(){
 try{
  const response=await fetch('/api/session',{cache:'no-store'}),session=await response.json();
  if(!response.ok)throw Error('The board could not be loaded. Refresh to try again.');
  const shell=await fetch('/app-shell.html',{cache:'no-store'});if(!shell.ok)throw Error('The app could not be loaded. Refresh to try again.');
  document.body.innerHTML=await shell.text();
  const button=document.createElement('button');button.type='button';button.className='secondary';
  button.textContent=session.email?'Sign out':'Sign in with Google';
  button.onclick=async()=>{if(!session.email){signIn();return;}button.disabled=true;try{const r=await fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw Error();location.reload();}catch{button.disabled=false;button.textContent='Retry sign out';}};
  document.querySelector('.header-actions').append(button);
  if(!session.isAdmin){const admin=document.createElement('button');admin.type='button';admin.className='secondary';admin.textContent='Admin login';admin.onclick=()=>signIn(true);document.querySelector('.header-actions').append(admin);}
  if(session.publicView||session.role==='viewer'){
   document.body.dataset.publicView='true';
   const notice=document.createElement('div');notice.className='public-view-notice';
   const text=document.createElement('span');text.textContent=session.email?'View only · Ask an admin to link your Google email to an active student.':'View only · Sign in with Google to make changes';notice.append(text);
   const signin=document.createElement('button');signin.type='button';signin.className='secondary';signin.textContent='Sign in with Google';signin.onclick=()=>signIn();notice.append(signin);document.querySelector('main').prepend(notice);
   document.addEventListener('click',e=>{if(e.target.closest('[data-advance],[data-block],[data-finish-piece],[data-cots-order],[data-cots-receive],[data-vendor-cart],[data-cots-cart]')){e.preventDefault();e.stopImmediatePropagation();signIn();}},true);
   const readonly=()=>{
    for(const id of ['migration-backup','unsynced-backup','cleanup-backup'])document.getElementById(id).hidden=true;
    for(const form of document.querySelectorAll('#work-form,#cots-form')){
     if(!form.querySelector('.public-readonly-note')){const note=document.createElement('p');note.className='public-readonly-note helper';note.textContent='View only. Sign in with your approved team Google account to change this part.';form.prepend(note);}
     for(const field of form.querySelectorAll('input,textarea,select,button[type=submit]'))field.disabled=true;
    }
    for(const stage of document.querySelectorAll('[data-status]'))stage.disabled=true;
   };
   new MutationObserver(readonly).observe(document.body,{childList:true,subtree:true});readonly();
  }
  await import('./app.js');
  if(new URLSearchParams(location.search).get('admin')==='1'&&session.isAdmin){
   const observer=new MutationObserver(()=>{const tab=document.getElementById('admin-tab');if(!tab.hidden){tab.click();observer.disconnect();}});observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden']});
   const tab=document.getElementById('admin-tab');if(!tab.hidden){tab.click();observer.disconnect();}
  }
 }catch(error){document.body.replaceChildren(root);root.querySelector('[role=status]').textContent=error.message;}
}
start();
