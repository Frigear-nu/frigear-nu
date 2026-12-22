import myWristbands from '../../preload/my-wristbands'

// The caller's active wristbands, one per operation that is not archived, with the operation: what "My wristband" on
// the dashboard shows. Only the caller's own bands, and only the last 4 characters of a UID.
export default defineEventHandler(myWristbands)
