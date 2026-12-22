import myOperations from '../../preload/my-operations'

// The operations the caller takes part in (`operations:participation:resolve`), answered by the modules that know
// participation (crew). Empty while no such module is installed.
export default defineEventHandler(myOperations)
