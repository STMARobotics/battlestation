import {createHostedApi} from './hosted-api.js';
import {postgresWorkspaceDatabase} from './netlify-database.js';
export {publicBoard} from './hosted-api.js';
export function netlifyNamespace(env){return env.CONTEXT==='production'?'netlify:production':'netlify:preview:'+String(env.BRANCH||'preview').replace(/[^\w/-]/g,'_');}
export function createNetlifyApi(options){return createHostedApi({...options,getWorkspaceDatabase:()=>postgresWorkspaceDatabase(options.getDatabase(),netlifyNamespace(options.getEnv()))});}
