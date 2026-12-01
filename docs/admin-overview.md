# Admin overview and themes

Open **Admin → Overview** for the selected project's completion percentage, manufacturing stage distribution, overdue and blocked cards, pending approvals, purchasing counts, subsystem progress and manufacturing timeline. Machine capacity is labeled as shared across all projects. Student, project, machine and import settings are under **Manage**.

Completion uses confirmed good-piece counts and the same demand calculation as Production, including explicit spare targets. Historical revisions are excluded. Cards missing from the latest BOM remain in the denominator until reviewed, and appear under Needs attention. The stage bar is a separate distribution of current cards, labeled accordingly.

The Gantt-style timeline uses **Planned start** and **Due date** from the part popup. Admins can set the project's overall deadline with **Edit project dates**. Blue bars show saved plans, yellow bars show recorded work where a start was logged, green bars identify completed cards and diamonds identify due dates. A due-only card gets a marker without an invented start date. Unscheduled cards are counted explicitly. The default window shows two weeks of history and six weeks ahead; **Show all dates** includes the rest of the schedule. Click a row, bar or deadline marker to open the same part popup. No forecasts or runtime estimates are inferred from completion percentages.

The **Dark mode / Light mode** control works throughout the app and in Shop mode. Each browser remembers its own preference, and a reload restores it before the hosted app loads. Light remains the default for browsers without a saved preference. This preference is separate from team records and permissions.

The Shop display includes an always-visible clock with the time and date in America/Chicago, labeled CT. It remains visible in the narrower layouts as well as on the shop board.
