import * as operations from '../../../src/runtime/server/db/schema.sqlite'
import * as wristbands from '../../../src/runtime/server/db/wristbands.sqlite'
import { users } from '../../../../users/src/runtime/db/schema.sqlite'

// `@nuxthub/db` for unit tests that import the module's seed: the module's own tables, and `users` as an app with
// `@frigear-nu/users` has it. No database.
export const schema = { ...operations, ...wristbands, users }
