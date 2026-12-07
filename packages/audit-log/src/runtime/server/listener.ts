import { defineActionListener } from '@frigear-nu/module-kit/server'
import { writeAuditAction } from './utils/audit'

// Every recorded action (`recordAction` of `@frigear-nu/module-kit`), of every kind, becomes an entry of the log.
// Registered as an `await` listener: the entry is written before the request answers.
export default defineActionListener(action => writeAuditAction(action))
