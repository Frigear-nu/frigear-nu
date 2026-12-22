import availableSwaps from '../../preload/swaps'

// The swap marketplace: the open swaps I could take (published, not started, not mine, on shifts I am eligible for and
// not on already), each with my own live offer (`myOffer`). The owners show by name only.
export default defineEventHandler(availableSwaps)
