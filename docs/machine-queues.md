# Machine queues and student batches

The shared shop inventory starts with the team's confirmed machines: one CNC router, one CNC mill, one CNC lathe, three manual mills, three manual lathes, two lasers, and one big laser. Each row is a physical machine. **Admin → Shop machines and stock thickness** can add machines or take them out of service. Big Laser is a separate manufacturing process so its jobs do not consume a small laser's slot.

## Record stock thickness

The Onshape BOM does not supply thickness. BattleStation never infers it from CAD, part names or material names. An admin records it in the part popup, or uses **Set thickness on multiple parts** to select a group and enter a value once. Explicit units are required, such as `1/8 in`, `0.125 in`, or `3.175 mm`. Equivalent inch and millimeter values group together. `3 mm` and `1/8 in` remain separate. Thickness is local manufacturing metadata and survives later BOM imports; old revisions retain their previous values. A new V2 starts without a recorded thickness.

The bulk editor can confirm stock availability for the selected cards. Drawing review and the rest of the existing readiness checks still apply. Students cannot change thickness through workspace saves.

## Build a batch as a student

Open **My work → Build a batch**, choose the process, material and saved thickness, then select part cards. Up to 50 cards can share a batch. The picker includes current, not-started cards from all active projects, excludes cards already in another batch, and disables cards with unmet readiness checks. Cards with unknown thickness are counted separately so an admin can prepare them.

The student's verified roster account becomes the operator. Admins can choose an active student when building a batch. Parts remain separate records with separate counts, histories and approvals. Making a batch does not change assignments or manufacturing stages. A batch may include another student's assigned card; the proposed transfer is shown in the admin move review and only takes effect on approval.

If a machine is free, queuing the batch requests Cutting for its parts. Otherwise the batch remains queued. **Request cutting** becomes available when capacity frees up. These are requests, never machine-control commands or automatic cutting. An admin still reviews every part's move. The operator can request Finishing for the batch's cutting cards together, with individual admin approvals retained.

## Shared machine availability

Both **Shop mode → Team tasks** and **Shop mode → Machines** show the shared queues. Machines are shared across projects. A cutting request reserves a slot immediately, so two students cannot claim the same router while an admin reviews requests. One compatible batch uses one slot and one operator. The machine remains occupied until all cutting/pending-cutting cards in that run have left machine work through approved moves or returned requests. Taking an occupied machine out of service is rejected until its work is stopped or finished.

The server enforces capacity on student requests, shop requests, batch requests and direct admin workspace moves. Stale saves cannot overbook a machine. Existing overlapping legacy work is flagged for admin resolution rather than silently discarded. Splitting an existing multi-quantity card into A/B/C cards preserves its single physical machine run and prior production counts.

My work keeps the student's assignments visible but recommends available work first, including finishing and ready unassigned jobs. Queued assignments state which machine is in use, or which batch operator will cut them. The shared shop display offers an idle machine to one present student at a time. Queue order reflects priority and due dates; it is not a promised start time or a runtime estimate. Starting real work always rechecks shared capacity on the server.

Attendance remains a separate optional connection. Machine state works from shared manufacturing records even while Puncher is unavailable. Shop move requests still require a fresh check-in; ordinary My work requests retain their existing verified-account access.

## Verification

`node --test test/machine-queues.test.js` covers the physical inventory, unit conversion, batch ownership, assignment transfers, per-part review, occupied-machine suggestions, concurrent claims, mixed-stock rejection and machine permissions. The existing import split tests also verify that historical in-progress batches retain their machine occupancy and readiness exceptions.
