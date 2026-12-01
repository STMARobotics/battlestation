import {createPuncherReader} from '../aws/puncher.js';
import {createHostedApi} from './hosted-api.js';
import {postgresWorkspaceDatabase} from './netlify-database.js';
export {publicBoard} from './hosted-api.js';
export function netlifyNamespace(env){return env.CONTEXT==='production'?'netlify:production':'netlify:preview:'+String(env.BRANCH||'preview').replace(/[^\w/-]/g,'_');}
export function createNetlifyApi(options){return createHostedApi({...options,getAttendance:env=>env.PUNCHER_TABLE_ARN?createPuncherReader({tableArn:env.PUNCHER_TABLE_ARN}):null,getWorkspaceDatabase:()=>postgresWorkspaceDatabase(options.getDatabase(),netlifyNamespace(options.getEnv()))});}
