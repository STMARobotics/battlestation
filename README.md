# BattleStation

Framework-free manufacturing, Prototyping, Design, COTS, Shop, and Admin workspace for FRC Team 7028. The browser
application remains DOM/event driven while the shared HTTP service, authentication, and storage are TypeScript
workspaces backed by a single DynamoDB table.

## Architecture

- `ui/`: existing browser application and behavior tests.
- `service/`: one Web `Request`/`Response` service shared by local Node.js development and Lambda.
- `cdk/`: certificate, backend, and frontend CloudFormation stacks.
- `compose.yaml`: DynamoDB Local for all stateful development.

Workspace snapshots use immutable size-bounded chunks in DynamoDB and a conditional pointer. OAuth state and hashed
sessions use the same table with TTL. S3 contains only private frontend assets behind CloudFront. Attendance-dependent
Shop actions fail closed; no direct attendance database access exists.

## Local development

Node.js 24 or newer is required.

```sh
npm ci
docker compose up -d
npm run db:init
npm run dev
```

Open `http://127.0.0.1:7028`. Local development is loopback-only and supplies an isolated administrator identity. The
identity tooling is not copied into deployment assets.

## Verification

```sh
npm run typecheck
npm run test
npm run build
npm run cdk:synth
```

Behavior tests run against the same shared service and in-memory storage contract. Store tests cover large Unicode
snapshots, conditional revision conflicts, unpublished chunks, corruption rejection, TTL records, and one-time OAuth
state.

## Onshape imports

Admins open **Admin > Manage > Onshape import** and choose the destination project for each import. They can browse
or search the connected Onshape API account's documents, choose a workspace and assembly BOM, then select the rows
to import. A pasted assembly BOM link is also supported. Different documents can feed the same project, and the same
document can be imported into different projects. Changing the destination rebuilds the preview with that project's
subsystem assignments. Existing progress and purchasing records remain with their original project.

The library reflects the account that owns the server's Onshape API keys, not the user's Google sign-in. That account
must have read access to the source document. Default BOM links are optional when selecting a source interactively.
Library browsing uses admin-only, read-only document, workspace and assembly metadata requests. Only the chosen
assembly BOM supplies imported parts; no CAD writes or document-wide geometry scans are performed. Metadata is loaded
on demand in bounded pages and cached on the server for 30 seconds. Automatic import continues to use only the last
confirmed source, project and row selection while that browser remains open.

## Backup import

Backups remain version 1 with additive schema version 2 and can be safely normalized by the service:

```sh
npm run import:backup -- --file ./verified-backup.json --dry-run
npm run import:backup -- --file ./verified-backup.json --stage local
```

AWS import requires explicit table, stage, base revision, and `--allow-aws`; normal tests and CI never import live data.
See [AWS setup and cutover](docs/aws.md).

## Hosting and cutover

`npm run test` performs only local verification. It does not sign in to AWS, create resources, move records, change DNS,
or publish assets. Production deployment is a separate `main` workflow with the scoped role described in
[AWS deployment role](docs/aws-deployment-role.md).

The sole AWS application address is `battlestation.7028robotics.com`. Authentication is restricted to Google OIDC
within `stmarobotics.org`; Gmail and external domains are not exceptions. A verified backup, record/checksum
comparison, and explicit production approval are required before cutover.
