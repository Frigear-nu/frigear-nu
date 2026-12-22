import inboxSummary from '../../preload/summary'

// Counts for the dashboard items: open or pending threads nobody has, and those assigned to the caller, in the
// mailboxes they read and among the threads not hidden from them.
export default defineEventHandler(inboxSummary)
