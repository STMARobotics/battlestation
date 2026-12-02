const emails=value=>String(value||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
export function accessSettings(env,workspace){
 const configured=emails(env.ADMIN_EMAILS);
 return {owner:configured[0]||'',configured,assigned:workspace?.adminAccess?.emails||[]};
}
export async function adminAccessApi(request,{store,row,workspace,settings,email,isAdmin}){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Content-Type':'application/json'}});
 if(!isAdmin)return reply({error:'Only admins can view account permissions.'},403);
 const describe=()=>({owner:settings.owner,canManage:email===settings.owner,revision:row?.revision||0,accounts:[...new Set([...settings.configured,...settings.assigned])].map(email=>({email,protected:settings.configured.includes(email)}))});
 if(request.method==='GET')return reply(describe());
 if(request.method!=='POST')return reply({error:'Method not allowed.'},405);
 if(!settings.owner||email!==settings.owner)return reply({error:'Only the first configured admin can assign or remove admins.'},403);
 if(!row)return reply({error:'Initialize the workspace before assigning admins.'},409);
 const text=await request.text();if(text.length>2000)return reply({error:'Request is too large.'},413);
 let body;try{body=JSON.parse(text);}catch{return reply({error:'Invalid request.'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return reply({error:'Invalid request.'},400);
 const target=String(body.email||'').trim().toLowerCase();
 if(!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(target)||target.length>254||!['grant','revoke'].includes(body.action))return reply({error:'Enter a valid account email and action.'},400);
 if(body.baseRevision!==row.revision)return reply({error:'The workspace changed. Refresh permissions and try again.'},409);
 if(settings.configured.includes(target))return reply({error:'The initial admin accounts are protected. Manage those in the hosting configuration.'},400);
 if(body.action==='grant'&&settings.domain&&!target.endsWith('@'+settings.domain))return reply({error:'Use an account in the team Google Workspace domain.'},400);
 const assigned=new Set(settings.assigned);
 if(body.action==='grant')assigned.add(target);else assigned.delete(target);
 if(assigned.size>100)return reply({error:'At most 100 additional admins can be assigned.'},400);
 const next={...workspace,adminAccess:{emails:[...assigned].sort(),history:[...(workspace.adminAccess?.history||[]),{actor:email,email:target,action:body.action,at:new Date().toISOString()}]}};
 let saved;
 try{saved=await store.saveWorkspace(row.revision,JSON.stringify(next));}
 catch(error){if(error.status===409)return reply({error:'The workspace changed. Refresh permissions and try again.'},409);throw error;}
 settings.assigned=next.adminAccess.emails;row.revision=saved.revision;return reply(describe());
}
