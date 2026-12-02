# Architecture

BattleStation uses npm workspaces for the unchanged framework-free browser application, a TypeScript service, and CDK.
The local Node.js server and Lambda both call the same Web `Request`/`Response` route handler.

One DynamoDB table in `us-east-2` uses `pk`/`sk`, on-demand billing, AWS-managed encryption, TTL, and retained data.
Stage appears in every workspace, OAuth, and session key. Workspace saves:

1. validate and UTF-8 hash the complete JSON snapshot;
2. write bounded immutable chunks, all before publication;
3. conditionally advance one workspace pointer from the expected revision.

A conflict leaves only unpublished chunks. Reads validate the stage, revision, chunk count, order, and SHA-256 before
parsing. No workspace snapshot is placed in S3 or in one DynamoDB item. S3 is private frontend storage only.

Google OIDC uses PKCE, one-time state, nonce, Secure/HttpOnly/SameSite cookies, and SHA-256 session keys. OAuth state and
sessions expire through DynamoDB TTL. Secrets are loaded as SSM `SecureString` parameters only on the required route.

CloudFront serves the private S3 UI and forwards uncached `/api` requests to API Gateway HTTP API and one ARM64 Lambda.
The certificate stack runs in `us-east-1`; backend and frontend stacks run in `us-east-2`.
