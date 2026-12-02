# AWS setup and cutover

No implementation or verification command creates AWS resources or modifies DNS. The approved deployment account is
`738044534240`. Application resources use `us-east-2`; CloudFront certificates use `us-east-1`.

## Explicit context

The checked CDK context sets:

- app name: `frc7028-manufacturing`;
- root domain: `7028robotics.com`;
- preview hostname: `manufacturing-preview.7028robotics.com`;
- production hostname: `manufacturing.7028robotics.com`;
- Google domain: `stmarobotics.org`;
- stage: explicitly `preview` or `production`.

Set the dedicated Google Web client ID and initial administrator accounts in a reviewed CDK invocation; never commit
the client secret or Onshape credentials. Put OAuth and Onshape server credentials in SSM `SecureString` parameters:

- `/frc7028-manufacturing/<stage>/google-client-secret`
- `/frc7028-manufacturing/<stage>/onshape`

Google OAuth callback URLs are `https://<stage-hostname>/api/auth/callback`.

## Pre-deployment checks

```sh
npm ci
npm run cdk:synth
npm run test
aws sts get-caller-identity
```

The standard CI workflow never signs in to AWS. Review the synthesized infrastructure and the scoped policy in
[AWS deployment role](aws-deployment-role.md) before the separately approved manual workflow.

## Isolated cutover rehearsal

1. An existing administrator downloads and checks a complete backup. Keep a separately stored recovery copy.
2. Pause edits for the final transfer window.
3. Import the checked backup into an isolated local or approved preview table:

   ```sh
   npm run import:backup -- --file ./verified-backup.json --dry-run
   npm run import:backup -- --file ./verified-backup.json --stage local
   ```

4. Verify counts, active students, admin assignments, public/private filtering, conflict handling, revisions, scrap,
   COTS, backups, machine queues, and Onshape access.
5. Compare workspace counts and a canonical JSON SHA-256 before proceeding.
6. Keep the verified backup. Do not copy passwords, sessions, OAuth secrets, or the old database directly.

The AWS importer is intentionally gated:

```sh
npm run import:backup -- \
  --file ./verified-backup.json \
  --stage production \
  --table <explicit-deployed-table-name> \
  --base-revision 0 \
  --allow-aws
```

It is not run by tests or CI. The caller must confirm the selected table and stage.

## Production cutover

1. Explicitly approve the production release and GitHub environment.
2. Deploy from `main` with the repository-specific GitHub OIDC role.
3. Import only the approved backup with the explicit command above.
4. Compare counts and checksum and verify public/private views and administrator assignments.
5. Point users to the production hostname only after acceptance.
6. Retain the verified backup and prior host until acceptance is complete.

If rollback is needed, stop writes first, export all newly entered AWS work, and choose one authoritative source before
resuming. Never silently overwrite newer work with an older backup.
