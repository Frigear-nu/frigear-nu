import type { AuditCredential, AuditKind } from '../../types'

/** Every kind, `download` first: the viewer's kind filter lists them in this order. */
export const AUDIT_KINDS = ['download', 'change', 'access', 'security', 'other'] as const satisfies readonly AuditKind[]

export const AUDIT_CREDENTIALS = ['session', 'token', 'oauth', 'system', 'anonymous'] as const satisfies readonly AuditCredential[]

/** The badge colour of each kind in the viewer. */
export const AUDIT_KIND_COLORS = {
  download: 'info',
  change: 'neutral',
  access: 'neutral',
  security: 'warning',
  other: 'neutral',
} as const satisfies Record<AuditKind, string>

/** The module name the audit log records its own entries under (`audit.exported`, `audit.pruned`). */
export const AUDIT_MODULE = 'audit-log'

/** The name of the audit log's action listener (`registerActionListener`), the key of its entry in `recordAction`'s results. */
export const AUDIT_LISTENER = 'audit-log'

/** The most rows one CSV export holds; the rest of a larger match is left out (narrow the filters). */
export const AUDIT_EXPORT_MAX_ROWS = 50_000
