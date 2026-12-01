// Account controls stay outside view-specific actions so every dashboard can sign out.
export function mountHeaderAccount({current,onSignIn,onSignOut,root=document}){
 const account=root.querySelector('.header-account-actions'),actions=root.querySelector('.header-buttons');
 if(!account||!actions)return;
 if(current?.id){const name=root.createElement('span');name.id='header-account-name';name.className='account-name';name.textContent=current.name||current.userMetadata?.full_name||current.userMetadata?.name||current.email||'';name.title=name.textContent;account.append(name);}
 const button=root.createElement('button');button.id='header-auth-button';button.type='button';button.className='secondary';button.textContent=current?.id?'Sign out':'Sign in';button.onclick=current?.id?onSignOut:onSignIn;account.append(button);
 return button;
}
export function updateAccountName(workspace,identity,root=document){
 const email=identity?.email?.trim().toLowerCase(),student=email?workspace.students.find(s=>s.active&&s.email?.trim().toLowerCase()===email):null;
 const header=root.querySelector('#header-account-name'),shop=root.querySelector('#shop-account-name');
 const name=student?.name||header?.textContent||(!email?.endsWith('@7028.invalid')?email:'')||'';
 for(const label of [header,shop])if(label){label.textContent=name;label.title=name;label.hidden=!name;}
}
