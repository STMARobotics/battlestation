import {GetParameterCommand} from '@aws-sdk/client-ssm';
export function parameterReader(ssm,now=Date.now){
 const cached=new Map();
 return async name=>{
  if(!name?.startsWith('/7028-manufacturing/'))throw Error('Invalid parameter configuration.');
  const prior=cached.get(name);if(prior&&prior.until>now())return prior.value;
  const {Parameter}=await ssm.send(new GetParameterCommand({Name:name,WithDecryption:true}));
  if(!Parameter?.Value)throw Error('Server secret is not configured.');
  cached.set(name,{value:Parameter.Value,until:now()+300_000});return Parameter.Value;
 };
}
export async function onshapeEnvironment(env,readParameter){
 if(!env.ONSHAPE_PARAMETER)return env;
 const config=JSON.parse(await readParameter(env.ONSHAPE_PARAMETER));
 const allowed=['ONSHAPE_ACCESS_KEY','ONSHAPE_SECRET_KEY','ONSHAPE_SOURCE_URLS','ONSHAPE_BASE_URL'];
 if(!config||typeof config!=='object'||Array.isArray(config)||Object.keys(config).some(k=>!allowed.includes(k))||Object.values(config).some(v=>typeof v!=='string'))throw Error('Invalid Onshape server configuration.');
 return {...env,...config};
}
