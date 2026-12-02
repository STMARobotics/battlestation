import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {deploymentConfig,releaseConfig} from '../aws/deployment-config.js';

const env={AWS_DEPLOYMENT_STAGE:'production',AWS_ACCOUNT_ID:'111111111111',
 AWS_HOSTED_ZONE_ID:'ZTESTZONE',GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',
 ADMIN_EMAILS:' Owner@stmarobotics.org, admin@stmarobotics.org ',
 AWS_DEPLOY_ROLE_ARN:'arn:aws:iam::111111111111:role/github/battlestation',
 GITHUB_REPOSITORY:'STMARobotics/battlestation',GITHUB_REF:'refs/heads/main'};

test('release configuration links each stage to its branch, hostname and repository environment',()=>{
 const production=releaseConfig(env);
 assert.equal(production.hostname,'manufacturing.7028robotics.com');
 assert.deepEqual(production.adminEmails,['owner@stmarobotics.org','admin@stmarobotics.org']);
 assert.equal(production.oidcSubject,'repo:STMARobotics/battlestation:environment:aws-production');
 const preview=releaseConfig({...env,AWS_DEPLOYMENT_STAGE:'preview',GITHUB_REF:'refs/heads/preview'});
 assert.equal(preview.hostname,'manufacturing-preview.7028robotics.com');
 assert.equal(preview.oidcSubject,'repo:STMARobotics/battlestation:environment:aws-preview');
});

test('release rejects old repositories, mismatched stages, tags and roles from another account',()=>{
 for(const override of [
  {GITHUB_REPOSITORY:'ryan12274/Manufacturing-app'},
  {GITHUB_REF:'refs/heads/preview'}, {GITHUB_REF:'refs/tags/main'},
  {AWS_DEPLOYMENT_STAGE:'preview'},
  {AWS_DEPLOY_ROLE_ARN:'arn:aws:iam::222222222222:role/other'},
  {AWS_DEPLOY_ROLE_ARN:''}, {AWS_HOSTED_ZONE_ID:''}, {ADMIN_EMAILS:''},
  {CDK_DEFAULT_ACCOUNT:'222222222222'}
 ])assert.throws(()=>releaseConfig({...env,...override}));
 assert.equal(deploymentConfig({...env,CDK_DEFAULT_ACCOUNT:env.AWS_ACCOUNT_ID}).account,env.AWS_ACCOUNT_ID);
});

test('release preflight exits before deployment on bad settings without echoing environment secrets',()=>{
 const hidden='not-a-real-secret-for-output-check';
 for(const [override,expected] of [[{},0],[{GITHUB_REF:'refs/heads/preview'},1],[{AWS_DEPLOY_ROLE_ARN:hidden},1]]){
  const result=spawnSync(process.execPath,['scripts/check-aws-release.mjs'],{
   encoding:'utf8',env:{...process.env,...env,CDK_DEFAULT_ACCOUNT:env.AWS_ACCOUNT_ID,GOOGLE_CLIENT_SECRET:hidden,ONSHAPE_SECRET_KEY:hidden,...override}
  });
  assert.equal(result.status,expected,result.stderr);
  assert.ok(!(result.stdout+result.stderr).includes(hidden));
 }
});
