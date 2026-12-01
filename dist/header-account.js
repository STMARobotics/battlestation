// Account controls stay outside view-specific actions so every dashboard can sign out.
export function mountHeaderAccount({current,session,onSignIn,onAdminSignIn,onSignOut,root=document}){
 const account=root.querySelector('.header-account-actions'),actions=root.querySelector('.header-buttons');
 if(!account||!actions)return;
 if(!session.isAdmin){
  const admin=root.createElement('button');admin.type='button';admin.className='secondary';admin.textContent='Admin login';admin.onclick=onAdminSignIn;actions.insertBefore(admin,account);
 }
 const button=root.createElement('button');button.id='header-auth-button';button.type='button';button.className='secondary';button.textContent=current?.id?'Sign out':'Sign in';button.onclick=current?.id?onSignOut:onSignIn;account.append(button);
 return button;
}
