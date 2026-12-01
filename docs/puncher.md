# Puncher attendance for Shop mode

BattleStation reads current student check-ins from [STMARobotics/Puncher](https://github.com/STMARobotics/Puncher). It never checks people in or out, changes attendance, copies attendance history, or modifies Puncher infrastructure. The reader follows Puncher's schema v2 and current-occupant validation in `service/domain.ts` (reference commit `ec41468d021bfb2ac369aafe03e7f55461ec3a8a`).

## Connect the AWS preview

The AWS administrator must confirm the source table and authorize the BattleStation **preview Lambda execution role** to read it. Set the optional deployment setting:

```text
PUNCHER_TABLE_ARN=arn:aws:dynamodb:us-east-2:738044534240:table/puncher-data
```

Confirm that ARN with the Puncher owner before deployment. With this setting, the CDK stack grants only `GetItem` and `Query` on that exact existing table, restricted to leading keys `APP#PUNCHER`, `ACTIVE`, `USER#*`, and `ATTENDANCE#*`. It grants `Query` on that table's `GSI1` index restricted to `USERS`. No Scan, writes, table creation, or changes to Puncher's roles or policies are included. If the apps are in different AWS accounts, the source owner must also allow that execution role through a narrowly scoped table resource policy. Without configuration or permission, the screen reports that attendance is unavailable.

The Netlify adapter supports the same server-only setting for the temporary preview, but requires an administrator-configured AWS identity with the same read permissions. No AWS credentials have been provisioned by this change. Prefer the Lambda execution role when moving to AWS. Never put AWS keys, Puncher device tokens, Google tokens, or table records in browser settings.

This is a current-presence integration, not the historical Stats reporting reader. It deliberately reads Puncher's `ACTIVE` discovery and authoritative `CURRENT` pointer, then verifies the exact shop session, active student membership and cutoff. The names-only kiosk endpoint cannot supply stable account identities and is not used. All queries paginate; failed or unsupported reads produce no presence result.

## Link students

Sign in as an admin, open **Admin → Puncher attendance → Load Puncher students**, and select the corresponding Puncher account for each active BattleStation student. Links use stable IDs and are shared across projects. No automatic name or email matching occurs. A Puncher account can link to only one student. Removed accounts are excluded from the shop display. Administrators alone receive the source IDs and can change links; students only receive current roster IDs and names of unlinked occupants. Public visitors receive no attendance.

## Use the shop screen

Open **Shop mode → Team tasks**. All active projects are shown by default, with an optional project filter. Each present student gets their current job, a distinct next suggestion where available, and a large next-stage request button. Assigned work takes priority. Unassigned ready jobs are offered once across present students; pending claims, old revisions, missing CAD parts, finished work and archived projects are excluded.

A signed-in student can request their own move. An admin operating the shared screen can request a move for a checked-in student. Both actions go through the same individual admin review queue and preserve the current stage and good-piece count until approval. Every shop request verifies fresh presence on the server, and records the actual submitting account plus the selected worker. Existing assignment, readiness, stage-order and stale-save checks still apply. Finishing a legacy multi-piece batch requires an explicit good-piece count. Admin review remains available when Puncher is offline.

The display polls every 10 seconds while visible. Samples expire within 15 seconds of the start of the source read, or sooner at a session cutoff. Hiding the screen, going offline, failed reads and expired samples clear attendance and task buttons. Attendance is never stored in the workspace or browser storage. “No students checked in” is displayed only after a successful empty response.

## Local verification

`node --test test/shop-attendance.test.js` covers source pagination, expired and mismatched sessions, privacy, permissions, linking, task allocation, sample expiry and delegated requests. `node scripts/serve-shop-test.mjs` runs a separate local sample workspace on port 7040 with simulated Puncher presence. That sample server and its data are excluded from hosted builds.
