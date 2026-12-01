import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';

const hash=value=>createHash('sha256').update(value).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const emails=value=>String(value||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
export function verifyGoogleClaims(payload,env,nonce,now=Date.now()){
 const email=payload?.email?.trim().toLowerCase();
 const workspace=payload?.hd===env.ALLOWED_DOMAIN&&email?.endsWith('@'+env.ALLOWED_DOMAIN);
 const approvedGmail=email?.endsWith('@gmail.com')&&emails(env.ADMIN_EMAILS).includes(email);
 if(!payload?.sub||!email||payload.email_verified!==true||!['accounts.google.com','https://accounts.google.com'].includes(payload.iss)||payload.aud!==env.GOOGLE_CLIENT_ID||!Number.isFinite(payload.exp)||payload.exp<=now/1000||!equal(payload.nonce,nonce)||!workspace&&!approvedGmail)throw Error('Google identity could not be verified.');
 return {id:'google:'+payload.sub,email,hostedDomain:payload.hd||'',name:String(payload.name||email).slice(0,200)};
}
export function googleAuthentication({env,store,readParameter,fetcher=fetch,verifier=new OAuth2Client(),now=Date.now}){
 const origin=new URL(env.ALLOWED_ORIGIN);
 if(origin.protocol!=='https:'||origin.origin!==env.ALLOWED_ORIGIN||!env.ALLOWED_DOMAIN)throw Error('Configure the AWS public HTTPS origin and Workspace domain.');
 const prefix=env.DEPLOYMENT_STAGE==='production'?'__Host-7028-manufacturing':'__Host-7028-manufacturing-preview';
 const sessionName=prefix+'-session',stateName=prefix+'-oauth';
 const cookie=(name,value,age)=>`${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
 const value=(request,name)=>request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1);
 const reply=(body,status=200,cookies=[])=>{
  const headers=new Headers({'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Cookie','Referrer-Policy':'no-referrer'});
  for(const item of cookies)headers.append('Set-Cookie',item);
  return new Response(JSON.stringify(body),{status,headers});
 };
 const redirect=(url,cookies=[])=>{const response=reply(null,303,cookies);response.headers.set('Location',url);return response;};
 async function user(request){
  const token=value(request,sessionName);if(!token||!/^[\w-]{43}$/.test(token))return null;
  const saved=await store.get('session:'+hash(token));
  if(!saved||saved.expires<=Math.floor(now()/1000)||typeof saved.identity?.id!=='string'||!saved.identity.id.startsWith('google:'))return null;
  const email=saved.identity.email||'';if(saved.identity.hostedDomain!==env.ALLOWED_DOMAIN&&!(email.endsWith('@gmail.com')&&emails(env.ADMIN_EMAILS).includes(email)))return null;
  return saved.identity;
 }
 async function handle(request){
  const url=new URL(request.url),path=url.pathname;
  if(!path.startsWith('/api/auth/'))return null;
  const expected=path==='/api/auth/logout'?'POST':'GET';
  if(request.method!==expected)return reply({error:'Method not allowed.'},405);
  if(path==='/api/auth/logout'&&request.headers.get('Origin')!==origin.origin)return reply({error:'Open the app before signing out.'},403);
  try{
   if(path==='/api/auth/start'){
    if(!env.GOOGLE_CLIENT_ID?.endsWith('.apps.googleusercontent.com')||!env.GOOGLE_CLIENT_SECRET_PARAMETER)return reply({error:'Google sign-in is not configured yet.'},503);
    const state=random(),verifierValue=random(),nonce=random(),age=600;
    await store.put('oauth:'+hash(state),{verifier:verifierValue,nonce,returnTo:url.searchParams.get('admin')==='1'?'/?admin=1':'/'},Math.floor(now()/1000)+age);
    const target=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:origin.origin+'/api/auth/callback',response_type:'code',scope:'openid email profile',state,nonce,code_challenge:createHash('sha256').update(verifierValue).digest('base64url'),code_challenge_method:'S256',hd:env.ALLOWED_DOMAIN,prompt:'select_account'}).toString();
    return redirect(target.toString(),[cookie(stateName,state,age)]);
   }
   if(path==='/api/auth/callback'){
    const clear=cookie(stateName,'',0),state=url.searchParams.get('state');
    if(!state||!/^[\w-]{43}$/.test(state)||!equal(state,value(request,stateName)))return reply({error:'Sign-in expired. Start Google sign-in again.'},401,[clear]);
    const pending=await store.consume('oauth:'+hash(state),Math.floor(now()/1000));
    if(!pending||pending.expires<=now()/1000||url.searchParams.has('error')||!url.searchParams.get('code'))return reply({error:'Sign-in expired or cancelled. Try again.'},401,[clear]);
    const tokenResponse=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:await readParameter(env.GOOGLE_CLIENT_SECRET_PARAMETER),code:url.searchParams.get('code'),code_verifier:pending.verifier,grant_type:'authorization_code',redirect_uri:origin.origin+'/api/auth/callback'}),signal:AbortSignal.timeout(10000)});
    if(!tokenResponse.ok)return reply({error:'Google sign-in could not be verified. Try again.'},401,[clear]);
    let identity;
    try{const tokens=await tokenResponse.json();if(!tokens.id_token)throw Error();const ticket=await verifier.verifyIdToken({idToken:tokens.id_token,audience:env.GOOGLE_CLIENT_ID});identity=verifyGoogleClaims(ticket.getPayload(),env,pending.nonce,now());}
    catch{return reply({error:'Use an approved team Google account.'},401,[clear]);}
    const token=random(),age=7*24*60*60;
    await store.put('session:'+hash(token),{identity},Math.floor(now()/1000)+age);
    const old=value(request,sessionName);if(old)await store.delete('session:'+hash(old));
    return redirect(pending.returnTo==='/?admin=1'?'/?admin=1':'/',[clear,cookie(sessionName,token,age)]);
   }
   if(path==='/api/auth/logout'){
    const token=value(request,sessionName);if(token)await store.delete('session:'+hash(token));
    return reply({signedOut:true},200,[cookie(sessionName,'',0),cookie(stateName,'',0)]);
   }
   if(path==='/api/auth/session'){const identity=await user(request);return reply(identity?{signedIn:true,email:identity.email,name:identity.name}:{signedIn:false});}
   return reply({error:'Not found.'},404);
  }catch{return reply({error:'Google sign-in is temporarily unavailable. Try again.'},503,[cookie(stateName,'',0)]);}
 }
 return {handle,user};
}
