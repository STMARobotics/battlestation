# BattleStation: AWS hosting and Google sign-in

The source repository is [STMARobotics/battlestation](https://github.com/STMARobotics/battlestation). The AWS migration preparation is on `main` at the user's request. Future development still uses `preview`. A push validates the code; it does not create AWS resources, change DNS, copy live records, or change Netlify's settings. Keep Netlify available until the AWS release is explicitly approved and verified.

The design follows the team's [FMEA app](https://github.com/STMARobotics/fmea-app): private S3 frontend behind CloudFront, HTTP API Gateway, Node.js Lambda, Google authorization-code sign-in, DynamoDB sessions and SSM SecureString secrets. BattleStation’s Manufacturing, Prototyping and Design dashboards and server permission rules are shared with the existing adapters. Google sessions are specific to this app; this does not share FMEA cookies, secrets, tables, accounts or integration events.

| Environment | Address | Storage and secrets |
| --- | --- | --- |
| Preview | `https://manufacturing-preview.7028robotics.com` | Separate preview stack, tables, bucket and `/7028-manufacturing/preview/` parameters |
| Production | `https://manufacturing.7028robotics.com` | Separate production stack, tables, bucket and `/7028-manufacturing/production/` parameters |

The main app stack defaults to `us-east-2`, as in FMEA. CloudFront's certificate has its own stack in `us-east-1`. Stack names start with `frc7028-manufacturing-`; no FMEA resources are adopted or overwritten. Existing stack names and secret paths stay stable despite the BattleStation repository name. Unlike FMEA's automatic main deployment, this repository keeps the explicit manual cutover gate. Its public board remains readable without sign-in; server permissions protect changes.

## Prepare account configuration

Use the team's existing AWS account and an approved deployment role. Bootstrap CDK in `us-east-2` and `us-east-1` if the account owner has not already done so. This requires AWS account permissions and is not done by the build.

Set these public deployment settings in your shell or GitHub environment. Values in `.env.example` are examples; the build does not automatically read `.env`.

```text
AWS_DEPLOYMENT_STAGE=preview
AWS_ACCOUNT_ID=<12-digit account ID>
CDK_DEFAULT_REGION=us-east-2
AWS_HOSTED_ZONE_ID=<the 7028robotics.com Route 53 zone ID>
GOOGLE_CLIENT_ID=<dedicated Google OAuth Web client ID>
ADMIN_EMAILS=<comma-separated previously approved administrator emails>
```

Put the approved first admin first in `ADMIN_EMAILS`. That account owns admin assignments under **Admin > Manage > Admin accounts**. Initial configured admins are protected; the first admin can assign and remove additional team admins in the app. Do not copy the example addresses used in tests. A student roster entry does not grant admin privileges. Verify the AWS role points to the intended account before deployment.

## Configure Google

Create a dedicated Google OAuth 2.0 **Web application** client for BattleStation. Do not reuse FMEA's client secret. Add these exact redirect URIs:

```text
https://manufacturing-preview.7028robotics.com/api/auth/callback
https://manufacturing.7028robotics.com/api/auth/callback
```

Separate preview and production clients are supported and preferred. In that case, register only the matching callback on each client and set its ID in the corresponding environment.

Google's consent configuration must include the accounts that will sign in. An Internal Workspace audience includes the team's Workspace users, but excludes Gmail accounts. If retaining a previously approved Gmail administrator, configure the Google consent audience and test/published users accordingly. The server permits that Gmail identity only when its exact verified address is on `ADMIN_EMAILS`. Other users must have Google's verified `stmarobotics.org` hosted-domain claim.

The server verifies token signatures through `google-auth-library`, issuer, audience, expiration, verified email, hosted domain and nonce. Authorization requests use one-time, browser-bound state and PKCE. Google tokens never enter browser storage. Only a random HttpOnly, Secure, SameSite cookie is sent to the browser; a hash identifies the server-side session. Sessions expire after seven days and logout deletes the current session. OAuth attempts expire after ten minutes and cannot be replayed.

Everyone uses the same Google sign-in. Signing in verifies identity; it never claims the first admin role. Editing access comes from an active student roster entry linked to that Google email, or an explicit server allowlist. Admin access comes from the initial configuration or an assignment made by the first configured admin. Additional assignments use team-domain accounts, remain isolated by deployment stage, and are checked on every request. Changes record the actor and time and use revision checks to prevent concurrent overwrites. Only the owner can delegate admin access; other admins cannot promote accounts. Permission removal takes effect on the next request. Workspace imports and backup restores cannot change these permissions. Historical actor logs remain intact; this does not merge identities with other team apps.

The signed-in name appears in the normal header and shop controls. Ordinary student stage requests are limited to their own assigned parts and unassigned work they claim. In shop mode, an approved signed-in teammate may request the next stage for another present student or that student's machine batch. The server verifies current attendance, retains the assigned worker or batch operator, records the signed-in requester, and still requires individual admin approval. Public viewers cannot request moves. Admins can move any student's parts. Admin permissions are indicated by the Admin tab, with no separate admin sign-in or badge.

## Store server secrets

The AWS account owner must create the following **SSM Parameter Store SecureString** values in `us-east-2`, separately for each stage:

| Parameter suffix | Value |
| --- | --- |
| `/7028-manufacturing/preview/google-client-secret` | Preview OAuth client's secret |
| `/7028-manufacturing/preview/onshape` | JSON object below, using the existing approved read-only BOM credentials and source |
| `/7028-manufacturing/production/google-client-secret` | Production OAuth client's secret |
| `/7028-manufacturing/production/onshape` | Production's approved read-only BOM configuration |

Onshape parameter shape, with all values as strings:

```json
{
  "ONSHAPE_ACCESS_KEY": "<access key>",
  "ONSHAPE_SECRET_KEY": "<secret key>",
  "ONSHAPE_SOURCE_URLS": "[\"<approved assembly BOM URL>\"]",
  "ONSHAPE_BASE_URL": "https://cad.onshape.com"
}
```

Enter actual secrets through AWS's secure settings, not source files, workflow arguments or command history. The prepared Lambda can read only its stage's two parameter names. Its decrypt grant is restricted to SSM and those parameter ARNs. The supplied policy supports the default SSM-managed encryption key; a customer-managed key also needs an explicit key-policy grant. Secrets are cached server-side for up to five minutes. Onshape secrets are loaded only for an authenticated admin's read-only BOM request. The client never receives them.

## Build and review

```text
npm ci
npm test
npm run build:aws
npm run aws:synth
```

`build:aws` produces `aws-public/` and the separate bundled `aws-build/lambda/index.mjs`. It copies only browser files from the application, never local databases, `.env`, server code, the fake student login or server credentials. `aws:synth` requires the settings above and writes `cdk.out/`. Local tests synthesize isolated templates with synthetic account settings and do not contact AWS.

For a deployment review, after configuring the intended AWS role:

```text
node node_modules/aws-cdk/bin/cdk diff --app cdk.out --all
```

Run the deployment only after the release is authorized. The CDK stacks create new resources, install the certificate and DNS record for the selected hostname, and publish the application assets. `AWS_DEPLOYMENT_STAGE` defaults to `preview`; production must be explicitly selected.

## Optional GitHub deployment

`.github/workflows/aws.yml` validates preview/main pushes and pull requests without AWS credentials. Open **Actions > BattleStation AWS > Run workflow** in the new repository. A production review or deploy requires the `main` branch; a preview review or deploy requires `preview`. Select the matching stage. Leave `deploy` false to synthesize and review infrastructure changes without deploying them. Selecting true deploys after verification and the infrastructure comparison. Both manual paths require the AWS environment configuration below; ordinary push checks do not.

Create GitHub environments `aws-preview` and `aws-production`. Configure required reviewers and restrict deployment branches before enabling deployment. Set these environment variables separately:

```text
AWS_ACCOUNT_ID
AWS_HOSTED_ZONE_ID
AWS_DEPLOY_ROLE_ARN
GOOGLE_CLIENT_ID
ADMIN_EMAILS
```

Use GitHub OIDC roles scoped to the new repository, the exact GitHub environment and intended stack resources. AWS trust must require audience `sts.amazonaws.com` and the corresponding exact subject:

| GitHub environment | OIDC subject | Allowed branch |
| --- | --- | --- |
| `aws-preview` | `repo:STMARobotics/battlestation:environment:aws-preview` | `preview` |
| `aws-production` | `repo:STMARobotics/battlestation:environment:aws-production` | `main` |

An environment-based OIDC subject does not include the branch, so configure the environment's deployment branch restriction as well. Trust for `ryan12274/Manufacturing-app` will not authorize this repository. Do not copy FMEA's deployment-role ARN without its AWS owner's approval.

Before requesting AWS credentials, `npm run aws:check` validates the repository, branch, stage, admin configuration and deployment role's account. The workflow then confirms the actual signed-in account, synthesizes the stacks and runs a template comparison without creating a CloudFormation change set. Only the explicit deploy step changes resources. CDK synthesis also rejects conflicting configured and signed-in account IDs. These checks do not verify OAuth callbacks, secret contents or live permissions; complete those acceptance checks before cutover.

The manual job uses the approved GitHub environment as its release gate, then runs CDK noninteractively if deployment was selected. Configure CDK bootstrap permissions for both regions and scope the role to the intended account. This preparation does not configure any repository environment, role trust, secret, reviewer or AWS account permission.

## Move team data at cutover

1. Sign in as an existing admin on Netlify and download a full workspace backup from Admin. Keep a separate recovery copy and pause edits during the final transfer.
2. Deploy and verify AWS **preview** using isolated sample data first. Test an approved Google admin, a linked student and public viewing. Exercise imports, revision cards, student move requests, approval/return, COTS and logout.
3. When the production release is explicitly approved, deploy the production stage and sign in with an approved admin. Restore the verified Netlify backup through the existing Admin restore flow. This retains projects, students, parts, COTS, prototypes, design subsystems, revision links, histories, audit records and removed-record recovery. It does not transfer passwords or Netlify sessions. Restore cancels pending stage requests rather than replaying old approval intent; their historical audit records remain.
4. Compare project totals, quantities, completed work, vendor purchasing counts, assignments and revision links against the backup. Confirm Google email links in the roster. Retest server permissions and the approved read-only BOM.
5. Keep Netlify and the backup available until production acceptance. Point users at the AWS address only after acceptance. If rolling back, preserve/export any work entered on AWS before resuming writes elsewhere; do not silently overwrite one site's newer work with another site's backup.

No live data or secrets have been copied by this code change. The local `test@stmarobotics.org / test` account remains a local-only playground; it is not an AWS Google account and is never published.

## Storage and operating limits

The current shared workspace is a JSON snapshot with revision-checked saves. Because DynamoDB items are limited to 400 KiB, private S3 stores immutable snapshots and DynamoDB holds only the current revision, object key and integrity hash. Uploading an object does not publish it. A conditional pointer update selects one winner; conflicting or failed writes cannot replace the current workspace. Orphaned snapshots are retained, not prematurely deleted. Reads verify the content hash and stage prefix.

S3 data is encrypted, versioned, private and retained on stack deletion. DynamoDB tables use encryption, point-in-time recovery and retain-on-delete. Session TTL is enforced in code even before DynamoDB removes expired items. API Gateway and CloudFront do not cache API responses, cookies or OAuth responses. CloudFront forwards cookies and required viewer headers while using the configured application origin on Lambda; client-supplied identity headers are discarded.

Large JSON saves are compressed by the AWS browser adapter and decoded with an 8 MB output bound. JSON responses use gzip when accepted. Wire payloads are bounded below Lambda's synchronous limit, with explicit errors for oversized/incompressible requests rather than partial saves. The existing workspace save format still has its 8 MB request bound, including the concurrency base. Monitor workspace/history growth, S3 snapshot retention, DynamoDB/S3 costs, failed saves, function errors and API throttling. No historical records are automatically pruned.

Lambda's API timeout is 29 seconds. AWS BOM reads stop after 22 seconds and return an explicit timeout without saving partial results. Small BOM reads should be checked against the real AWS deployment before cutover; unusually large BOM/appearance lookups can require using a smaller assembly BOM source or a future asynchronous import job. A local test or template synthesis is not live AWS/Google acceptance.

Reference behavior: [Google OIDC validation](https://developers.google.com/identity/openid-connect/openid-connect), [DynamoDB large-item storage](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-use-s3-too.html), [S3 conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html), [HTTP API Lambda payloads](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html).
