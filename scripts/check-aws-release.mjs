import {releaseConfig} from '../aws/deployment-config.js';

try{
 const config=releaseConfig(process.env);
 console.log(`BattleStation AWS configuration checked: ${config.stage}, ${config.hostname}, ${config.region}.`);
 console.log(`GitHub environment: ${config.environment}. Branch: ${config.branch}.`);
 console.log(`Required OIDC subject: ${config.oidcSubject}`);
 console.log('Secrets and live AWS resources have not been checked or changed.');
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
