# Decisions

## 2026-12-01: low-cost AWS migration target

- Preserve the framework-free browser application.
- Use TypeScript service and CDK workspaces.
- Use one on-demand DynamoDB table for workspace chunks, pointers, OAuth state, and sessions.
- Keep the production stage in record keys and SSM paths.
- Use private S3 only for frontend assets.
- Use Google Workspace OIDC restricted to `stmarobotics.org`; do not allow Gmail or other domains, including for administrators.
- Do not add PITR, WAF, alarms, SNS, AWS Backup, VPC, NAT, load balancers, or other fixed-cost durability defaults.
- Do not add a direct attendance database integration. Attendance-dependent Shop actions remain unavailable.
- A separate, administrator-reviewed backup import is the only cutover input.

Future durability or monitoring changes require explicit approval, documented cost, and an update to this file.
