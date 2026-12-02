# Development and release workflow

- Canonical repository: `STMARobotics/battlestation`.
- Use `preview` for ongoing implementation and review; keep `main` as the production release branch.
- The 2026-12-01 AWS migration exception permits preparing this migration on `main`, but not committing, pushing,
  creating cloud resources, changing DNS, moving records, configuring secrets, or cutting over production.
- Implement and verify locally by default. Do not publish unless the user explicitly requests a preview or production
  release.
- Preserve public viewing and server-side permission checks. Keep audit history, removed records, CAD identities, and
  purchasing references out of public responses.
- AWS region: `us-east-2`; CloudFront certificate region: `us-east-1`.
- Production hostname: `manufacturing.7028robotics.com`.
- Preview hostname: `manufacturing-preview.7028robotics.com`.
- Google Workspace SSO is approved for the AWS adapter and is limited to `stmarobotics.org`, except configured
  administrator Gmail exceptions.
- Do not add a direct attendance database integration. Attendance-dependent Shop actions remain unavailable until a
  separate API contract is approved.
- Do not copy live records or secrets as part of implementation. Use a verified backup and the explicit import CLI
  only during an approved cutover.
