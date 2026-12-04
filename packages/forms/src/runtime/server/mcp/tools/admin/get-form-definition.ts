import { z } from 'zod'
import { DELIVERY_NOTICE } from '../../schemas'

export default defineScopedMcpTool({
  description: `Get a form including its draft/archived status (staff). Delivery settings are never returned. ${DELIVERY_NOTICE}`,
  permission: 'forms:manage',
  annotations: { readOnlyHint: true },
  inputSchema: { id: z.string() },
  handler: async ({ id }, { event }) => {
    const row = await authorizeFormRecord(event, id)
    const { delivery: _delivery, ...definition } = row.definition
    return { id: row.id, slug: row.slug, name: row.name, type: row.type, status: row.status, version: row.version, definition }
  },
})
