import {validateAwsConfig} from './cdk/stack.mjs';

// Shared by local synthesis and the GitHub release checks. Never read secrets here.
export function deploymentConfig(env){
 const account=env.AWS_ACCOUNT_ID||env.CDK_DEFAULT_ACCOUNT;
 if(env.AWS_ACCOUNT_ID&&env.CDK_DEFAULT_ACCOUNT&&env.AWS_ACCOUNT_ID!==env.CDK_DEFAULT_ACCOUNT)throw Error('AWS_ACCOUNT_ID and the signed-in AWS account do not match.');
 return validateAwsConfig({
  stage:env.AWS_DEPLOYMENT_STAGE||'preview',account,
  region:env.CDK_DEFAULT_REGION||'us-east-2',hostedZoneId:env.AWS_HOSTED_ZONE_ID,
  googleClientId:env.GOOGLE_CLIENT_ID,puncherTableArn:env.PUNCHER_TABLE_ARN,
  adminEmails:String(env.ADMIN_EMAILS||'').split(',').map(email=>email.trim().toLowerCase()).filter(Boolean)
 });
}

export function releaseConfig(env){
 const config=deploymentConfig(env);
 if(env.GITHUB_REPOSITORY!=='STMARobotics/battlestation')throw Error('AWS releases must run from STMARobotics/battlestation.');
 const branch=config.stage==='production'?'main':'preview';
 if(env.GITHUB_REF!==`refs/heads/${branch}`)throw Error(`The ${config.stage} stage must use the ${branch} branch.`);
 const role=String(env.AWS_DEPLOY_ROLE_ARN||'').match(/^arn:aws:iam::(\d{12}):role\/([\w+=,.@/-]+)$/);
 if(!role||role[1]!==config.account)throw Error('Set AWS_DEPLOY_ROLE_ARN to an approved deployment role in AWS_ACCOUNT_ID.');
 return {...config,environment:'aws-'+config.stage,branch,
  oidcSubject:`repo:STMARobotics/battlestation:environment:aws-${config.stage}`};
}
