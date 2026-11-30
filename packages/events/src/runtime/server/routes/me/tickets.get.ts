import myTickets from '../../preload/my-tickets'

// The caller's tickets; the same handler serves the account preload's `events:tickets:mine`.
export default defineEventHandler(myTickets)
