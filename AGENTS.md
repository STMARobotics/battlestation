# Development and release workflow

- The canonical repository is `STMARobotics/battlestation`. On 2026-12-01 the user explicitly requested the AWS migration preparation on `main` for this change. This exception does not authorize creating cloud resources or cutting over production. Future development keeps the default `preview` workflow below.

- Use `preview` for ongoing development and review. Reuse this branch unless the user requests another branch.
- Keep `main` as the production release branch. Do not commit or push development changes directly to `main`.
- Default to local implementation and local verification. Push requested shared previews to `preview`.
- Do not merge into `main`, push `main`, or deploy production to Netlify, Sites, or another host unless the user explicitly requests a release or production deployment. Finishing a code change alone does not authorize production publication.
- A request to preview a change authorizes a local preview or an existing configured non-production preview, not a production deployment.
- Preserve the current hosting audience, server credentials, and production records. Use isolated test data for preview verification.
- Netlify project `7028man` (https://7028man.netlify.app/) has `main` as its production branch and `preview` as its individually enabled branch deployment, verified 2026-11-23. Do not claim that a remote preview is available until its deployment succeeds. The preview branch now includes the native Netlify Functions / Database / Identity adapter. Build using netlify.toml. The original Sites database remains separate. Do not copy live records or release production implicitly. Sign-in providers and server secrets require the appropriate account configuration.
- Do not replace the server-backed application with a static-only deployment. Preserve shared storage, server-side permissions, and the approved read-only Onshape BOM integration.

- The user approved public viewing of the Netlify board on 2026-11-23. Sign-in is required only for changes. Keep audit history, removed records, CAD identities and purchasing references out of the public response. Google sign-in was not approved and remains disabled. The original Sites audience remains unchanged.

- AWS migration preparation and Google Workspace SSO were requested on 2026-11-30. Production hostname: `manufacturing.7028robotics.com`; isolated preview hostname: `manufacturing-preview.7028robotics.com`. Google SSO is approved for the AWS adapter. Netlify account settings remain unchanged until an explicit cutover. Prepare locally on `preview`; do not create AWS resources, change DNS, transfer records or secrets, or release production implicitly.
