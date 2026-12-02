# BattleStation

Source: [STMARobotics/battlestation](https://github.com/STMARobotics/battlestation). AWS hosting follows the team's FMEA architecture; see [AWS setup and cutover](docs/aws.md).

A project management workspace for FRC Team 7028. Manufacturing, Prototyping, and Design are implemented; Assembly and Programming show Under construction. Shop mode opens a dedicated touch-friendly team task display. The Netlify host installs the dependencies listed in package.json.

## Prototyping workspace

Select **Prototyping** and a project to see a responsive grid of prototype cards. Cards show a freeform status, assigned members, and labeled measurements. Admins create, edit, and remove prototypes, choose roster members directly in the editor, or enter a name with **Add & assign**. New members are saved to the roster together with the prototype; canceling discards pending additions. Existing names reuse their roster IDs. Admins can also add up to 50 custom decimal, whole-number, or text fields with optional units. Numeric values can remain blank until measured. Assignments use stable student IDs so renaming a student updates their prototype cards.

Prototypes use the shared workspace, project isolation, conflict resolution, backups, audit log, and removed-record recovery. The server enforces admin-only changes. Public viewers see cards and assigned member names, with no account emails, audit history, or removed prototypes.

## Design workspace

Select **Design** and a project for the same card grid as Prototyping. Admins use **Add Subsystem** in the top header to create cards with a subsystem name, HTTP/HTTPS CAD link, one responsible roster member, and paragraph review notes with the last-review date. New review notes default to today's Chicago date; admins can set the actual review date. Editing other fields preserves the review date. Unlinked CAD, unassigned responsibility, and unreviewed designs have clear empty states.

Design cards use shared storage, project isolation, backups, edit-conflict resolution, audit history, and removed-record recovery. Only admins can create, edit, or remove them, enforced by the server. Public cards include the entered CAD link, responsible member name, and review notes, without account emails or internal audit/recovery metadata.

## Run locally

Use Node.js 24 or newer (the local server uses `node:sqlite`):

```sh
node scripts/build-worker.mjs
node scripts/serve.mjs
```

Open http://127.0.0.1:7028. The local server creates an ignored `outputs/dev-workspace.sqlite` database and supplies a local development admin account. Hosted identity is supplied by the selected Netlify, Sites or AWS adapter. Validate with `node --test` and `npm run check`. Rebuild the Worker after changes to server code; browser assets are served directly during local development.

## Manufacturing workspace

The first navigation control selects the project; every project has a name and year. Admins can choose **New Project** at the bottom of the selector. Legacy projects without a year receive the current year and can be edited in Admin.

- **Parts:** sortable columns for part name/number, subsystem, stage, material, color, student, and due date. Admins add parts from the search toolbar and assign students from the roster.
- **Production:** project-wide Parts Made progress, compact Not Started / Cutting / Finishing / Done / Paused cards, subsystem filtering, and a four-stage board. Summary denominators always use the whole project, even when the board is filtered.
- **COTS:** vendor cards open order lists (or prepare WCP carts). The card count is the total required quantity for the vendor; its bar measures quantity already covered by stock or orders. The table shows Required, In House (available stock plus received purchases), Ordered, Status, and Expected. Order and Receive actions retain cumulative purchasing history.
- **Admin:** student roster and account linking, project names/years, BOM destination, Onshape import, CSV export, backup/restore, and activity/recovery. Former More-menu actions live here. Choose Parts or COTS before exporting CSV.
- **Todo:** visible to non-admins in place of Admin, showing unfinished assignments across all projects. Admins link a student's exact sign-in email in the roster. Names alone never identify the signed-in account. Existing unlinked students keep their assignments and appear in Todo once linked.

Students linked to an active roster email open to My work. They can request the next stage for their own or unassigned parts. Each request stays in its current lane until an admin approves it in the Stage move requests queue. Admins can return a request with a reason shown on the student’s card. Identity, assignments, readiness and current part details are checked on the server; stale requests must be returned and resubmitted. Requests and reviews use atomic `/api/moves` and `/api/moves/review` endpoints with verified audit actors. Direct admin moves remain immediate and cancel any pending request. Readiness setup is admin-only. Old Preparing records migrate to Not Started, and Finished records migrate to Done. Counts, student assignments, and activity history are preserved; obsolete approval fields are removed from active records. Historical audit logs remain intact. The retired review endpoint returns HTTP 410.

Readiness checks remain in part details as preparation information. Admins confirm these, select an active student, and record good quantities before marking Done. An incomplete quantity needs an admin short-close reason. Pauses retain a reason, resolution owner, next action, and history. Good plus rework quantities cannot exceed required quantity plus any explicit spare target.

## Purchasing and storage

COTS editing contains Part Name, Vendor, Vendor Part Number, Product Link, Quantity Required, Quantity Ordered, Existing Stock, Storage Location 1, Storage Location 2, Subsystem, and Expected Delivery. Hidden legacy fields (receipts, pack size, reservations, notes and order reference) are preserved through edits. Existing Stock excludes received purchases. In House = stock minus reservations plus received purchases. To order = max(0, required minus In House minus inbound purchases). Order quantities count individual pieces; WCP cart quantities count vendor packs. Opening a cart never records an order. Use the inline Order and Receive actions to record actual purchasing events.

Open a vendor card to prepare all outstanding items for that supplier and use **Add to cart** in the vendor popup. Individual COTS rows keep Order and Receive actions. WCP, AndyMark and SDS support combined cart links; REV uses a separate quantity-specific add link for each verified simple product. Exact SKUs or explicitly selected product options are required; unavailable, ambiguous or configurable products stay in the review list. SDS options without SKUs need a product link containing the selected `variant` ID. McMaster and other vendors retain copyable order lists and saved product links. WCP resolves the exact SKU used by its [Quick Order form](https://wcproducts.com/apps/quick-order), including when a saved link points to an old product group. Explicitly selected options must still match the SKU. AndyMark also resolves exact SKUs when a saved legacy or group link is stale. Its vendor popup offers a combined cart button plus a two-column SKU/pack-quantity copy for [AndyMark Quick Order](https://andymark.com/pages/quick-order); Quick Order uses the supplier’s sign-in. Cart preparation never changes ordered or received quantities. Integrations use public GET catalog reads only, with fixed vendor hosts and no customer or Onshape credentials. Cart URL formats follow the [Shopify cart permalink documentation](https://shopify.dev/docs/apps/build/checkout/create-cart-permalinks) and [BigCommerce add-to-cart documentation](https://docs.bigcommerce.com/developer/docs/admin/checkout-and-cart/custom-checkouts/add-to-cart-ur-ls).

## Shared storage, roles, and recovery

The existing Site sharing policy and D1 `DB` binding are unchanged. Sites supplies authenticated identity. Runtime `ADMIN_EMAILS` lists admins; optional `VIEWER_EMAILS` lists read-only accounts. Legacy `LEAD_EMAILS` accounts have the same stage restrictions as members. Only admins manage catalogs, assignments, part metadata, and BOM destinations. Student roster emails link My work assignments and do not grant Site access or app roles.

The backup envelope remains version 1, with additive schemaVersion 2 operations. Offline editing is unavailable. Pending saves are retained in browser storage, and conflicting edits require explicit resolution. Errors and pending saves stay visible; routine Saved and last-refresh text are hidden. Backups validate before applying, restore previews counts, and removed records remain recoverable in Admin. Audit includes the authenticated actor and before/after values. The workspace request limit remains 8 MB.

## Onshape integration

The explicitly configured assembly BOM is the only source of part discovery. Signed GET requests retain `generateIfAbsent=false`, `indented=false`, `includeExcluded=false`, and `includeTopLevelAssemblyRow=false`. No document scans, Part Studio discovery, BOM creation, or Onshape writes are performed.

Colors use BOM appearance/color data when present. Otherwise the server reads appearance metadata for only the exact manufactured leaf parts identified by that BOM, using each part's document, element, configuration, and workspace/version/microversion. Linked versions include the approved assembly document context. These color-only reads do not discover or import extra parts. They use the [Onshape part metadata API](https://onshape-public.github.io/docs/api-adv/metadata/), with bounded responses, four concurrent requests, deduplication per CAD appearance target, and the existing overall import timeout. Purchasing quantities and COTS imports remain unchanged.

Part colors are generalized into Black (`#000000`), White (`#ffffff`), Blue (`#001489`), or Yellow (`#ffd400`). Hue families accept shades such as gold, pale yellow, navy, and light blue; exact source matches are not required. Parts and Todo show a Color column, and compact Production cards place a dot next to the part name. White has a contrasting outline. Missing colors use an outlined placeholder until available; import warnings identify unavailable colors without clearing an existing color. Admins can select one of the four colors in part details. Onshape owns imported color unless the part's local CAD metadata override is enabled. Source hex values remain in private Onshape metadata; public views receive only the canonical team color.

Runtime secrets:

- `ONSHAPE_ACCESS_KEY` and `ONSHAPE_SECRET_KEY`: API credentials.
- `ONSHAPE_SOURCE_URLS`: JSON array of authorized assembly URLs, including document, workspace/version, and element IDs.
- `ONSHAPE_BASE_URL`: optional Onshape origin, default `https://cad.onshape.com`.

For local integration testing, copy `.env.example` to ignored `.env`, enter credentials, and start with `node --env-file=.env scripts/serve.mjs`. Never commit secrets.

Leaf parts with numbers beginning 7028 import into Parts. Each required manufactured unit gets its own quantity-one record. A BOM quantity of three creates `Rear Rail (A)`, `Rear Rail (B)`, and `Rear Rail (C)`; every instance keeps the original part number. Lettering continues with `(AA)` after `(Z)`. A source with quantity one keeps its original name until it becomes a multi-instance part. COTS remains aggregated by vendor/SKU with its full purchasing quantity.

Instances use the CAD source identity and a stable unit ordinal. Repeated imports reuse their IDs, student assignments, stages, and production counts. Quantity increases create additional unassigned instances without reopening completed units. Quantity reductions retain excess instances and flag them for review rather than deleting work; returning demand reuses those instances. Existing imported batches split on the next import, keeping the original record ID for instance A. Completed, spare, rework, and scrap totals are distributed without duplication, and existing workflow/history is preserved. This conversion is admin-only and does not create new approvals. Source changes still invalidate affected readiness checks. Expanded imports are limited to 10,000 manufactured instances.

Other numbered leaf parts and explicitly purchased/standard content import into COTS. Unidentified custom rows, excluded rows, and subassemblies are skipped. Repeated imports preserve purchasing progress. Distinct CAD identities sharing a number stay separate; manual collisions require explicit resolution. Missing source entries are flagged rather than deleted. Auto-import remains an explicit browser opt-in every five minutes while open and visible.

## Hosting

The retained `.openai/hosting.json` identifies the existing Site and D1 binding. `node scripts/build-worker.mjs` generates the Worker with embedded browser assets at `dist/server/index.js`; generated outputs are ignored by Git. Local development changes do not modify the live Site until deployed.

## Netlify preview and release

Netlify uses `netlify.toml` and `node scripts/build-netlify.mjs` to publish `netlify-public`, deploy the API Function, and connect Netlify Database and Identity. The plain Worker build is for Sites and local development; it is not a complete Netlify deployment. Keep the Netlify configuration, server adapter, package dependencies, and browser authentication files together when merging branches.

Use `preview` for development. Release to `main` only on an explicit user request. Preview and production use separate database branches and namespaces. Configure `ADMIN_EMAILS` and the approved read-only Onshape credentials in the matching Netlify deploy context. Production settings are not inherited from the preview branch. Public viewing remains available; verified approved accounts are required for changes. Google sign-in remains disabled. Never commit credentials.

## Selecting BOM imports and manufacturing revisions

In Admin, choose a BOM destination and open Onshape import. Pick a configured assembly BOM or paste another Onshape assembly tab link on the connected server. The API signs read-only GET requests; it never edits a document or scans all document tabs. Find parts, search the BOM, and select the manufacturing and COTS rows to import. Partial imports do not flag unselected items or other documents as missing. Auto-import remembers the last confirmed source, project and row selection; editing the selection pauses it for review. During manual import, optional batch setup applies one process and explicitly checked readiness confirmations only to selected current manufacturing cards. Every scan starts with unchecked confirmations. Auto-import never repeats batch setup, and source changes still invalidate affected readiness checks.

Subsystem names are editable per project under **Admin → Subsystem assignments**. For `7028-26-2-1004`, `7028` is the team, `26` is 2026, `2` is the robot, `1` is the subsystem code, and `004` is the part within it. Starter names are General (0), Drivetrain (1), Intake (2), Indexer (3), Shooter (4), Climber (5), Electrical (6), Structure (7), Endgame (8), and Other (9). Only admins see the assignment controls. Students see subsystem labels on parts. Admins can rename any code and preview the affected card count before saving. Saving applies the rules to current matching cards in that project, preserving production work and previous revisions. Blank rules keep existing labels and stop future automatic assignment for that code. New parts, edited part numbers and BOM imports use the project's rules. The import panel also allows editing the rules, applying them only to selected manufacturing rows. Other numbering formats remain unchanged.

The part popup uses **Mark as scrap** in place of Create V2. It adds exactly one to the scrap count and returns the same card to Not Started, retaining its assignment, CAD identity, settings and history. An optional reason (up to 1,000 characters) appears beside the button and is retained in the report and history. A scrapped completed piece is removed from the good-piece count; already-good pieces in a partial batch are retained. Pending stage moves are cancelled, the card leaves its machine batch, and other batch cards retain their reservations. Admin receives an in-app scrap notification that stays until acknowledged. Admin Overview shows the selected project's total scrapped pieces, including previous versions and removed cards, plus reports still needing review. Restored records are counted once, and acknowledgement does not reduce scrap totals. Ordinary students may scrap their own cards; shop mode follows the shared-station permissions and attendance checks. Admins may scrap any current card. Public viewers and historical cards remain read-only. Requests use server revision and part-snapshot checks. Existing V1 / V2 history links remain available, and BOM imports preserve scrap records without duplicating notifications when legacy batches split. No Onshape write is involved.

Every actual manufacturing stage change prompts the admin to confirm the worker, including later stages, preassigned parts, backwards moves, and Done. The current worker is prefilled, and the selected active student is saved as the new assignment and worker. Dragging, stage menus and the part detail form share this flow. Readiness and completed quantities must be valid first; canceling the worker prompt leaves the part unchanged.

### Local student playground

Run `node scripts/build-worker.mjs`, then `node scripts/serve-workflow-test.mjs`. Sign in at http://127.0.0.1:7037/ using the fake account `test@stmarobotics.org` and password `test`. The test admin at http://127.0.0.1:7038/ approves or returns moves on the same sample workspace. Both listen only on loopback and use the ignored `outputs/student-playground.sqlite` database. This login is local development tooling, is excluded from Netlify builds, and does not create an Identity account or grant access to the live board. Sample BOM imports use fixed practice rows without calling Onshape.

## AWS and Google SSO preparation

BattleStation has a separate AWS build for CloudFront/private S3, HTTP API Gateway, Lambda, private versioned workspace snapshots, DynamoDB sessions/revision tracking and Google Workspace SSO. It preserves Manufacturing, Prototyping, Design and the current student move review queue. Run `npm run build:aws` and follow [the AWS setup and cutover guide](docs/aws.md). Production address: `manufacturing.7028robotics.com`; preview: `manufacturing-preview.7028robotics.com`. Pushes run verification only. The **BattleStation AWS** workflow can manually review infrastructure changes or deploy the selected stage after repository, branch and account checks. AWS/Google configuration and an explicit cutover are still required. Netlify remains available during preparation.

## Shop attendance

Shop mode uses Puncher check-ins and individual stage-move requests. See [Puncher setup and permissions](docs/puncher.md) for the optional read-only AWS connection and one-time admin student links.

## Machine queues and student batches

The shared shop inventory includes all 12 team machines. Students can build batches from parts with the same recorded thickness, material and process, while My work prioritizes available work over occupied machines. Admins enter thickness individually or in bulk; no thickness is inferred from the BOM. See [machine queues and batching](docs/machine-queues.md).

## Admin overview and dark mode

Admin's Overview shows completion, subsystem progress, attention items and a timeline based on saved plans and actual recorded work. Manage contains the existing administration controls. The app and shop display include a remembered light/dark preference, and Shop mode always shows a Central Time clock. See [overview and theme details](docs/admin-overview.md).
