const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function adminAccessSettings({root,render,toast}){
 let data=null,message='',busy=false;
 async function request(method,body){const r=await fetch('/api/admin-access',{method,cache:'no-store',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),d=await r.json();if(!r.ok)throw Error(d.error||'Could not update account permissions.');data=d;}
 root.addEventListener('click',async e=>{
  const load=e.target.closest('[data-load-admin-access]'),remove=e.target.closest('[data-remove-admin]');
  if(!load&&!remove||busy)return;
  busy=true;message='';render();
  try{await request(load?'GET':'POST',remove?{action:'revoke',email:remove.dataset.removeAdmin,baseRevision:data.revision}:undefined);if(remove)toast('Admin access removed');}
  catch(error){message=error.message;}finally{busy=false;render();}
 });
 root.addEventListener('submit',async e=>{
  if(!e.target.matches('[data-grant-admin]'))return;e.preventDefault();if(busy)return;
  const email=e.target.elements.email.value.trim();busy=true;message='';render();
  try{await request('POST',{action:'grant',email,baseRevision:data.revision});toast('Admin access assigned');}
  catch(error){message=error.message;}finally{busy=false;render();}
 });
 return {section(){return '<section class="admin-section"><h2>Admin accounts</h2><p>Everyone uses the same sign-in. The first configured admin assigns additional admins.</p><button type="button" class="secondary" data-load-admin-access '+(busy?'disabled':'')+'>Refresh account permissions</button><p role="status">'+esc(message)+'</p>'+(data?'<p>First admin: '+esc(data.owner||'Not configured')+'</p><div class="admin-parts">'+data.accounts.map(a=>'<div class="student-row"><strong>'+esc(a.email)+(a.protected?'<small>Initial admin · Protected</small>':'')+'</strong>'+(data.canManage&&!a.protected?'<button type="button" class="secondary" data-remove-admin="'+esc(a.email)+'" '+(busy?'disabled':'')+'>Remove admin access</button>':'')+'</div>').join('')+'</div>'+(data.canManage?'<form data-grant-admin class="project-create"><label>Account email<input name="email" type="email" autocomplete="off" required maxlength="254" '+(busy?'disabled':'')+'></label><button type="submit" class="primary" '+(busy?'disabled':'')+'>Assign admin</button></form>':'<p>Only the first admin can change these permissions.</p>'):'')+'</section>';}};
}
