import { z } from 'zod'

const target = z.object({ type: z.string(), id: z.string() })

// Test-only: records an entry as the caller (cookie or bearer), through `recordAudit`, or `recordDownload` with
// `download`. Answers the stored entry.
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, z.object({
    action: z.string(),
    kind: z.enum(['download', 'change', 'access', 'security', 'other']).default('change'),
    module: z.string().default('testing'),
    target: target.optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    download: z.object({ format: z.string(), rowCount: z.number(), filters: z.record(z.string(), z.unknown()).optional() }).optional(),
  }).parse)
  if (body.download) {
    return recordDownload(event, { action: body.action, module: body.module, target: body.target, ...body.download })
  }
  return recordAudit(event, { action: body.action, kind: body.kind, module: body.module, target: body.target, data: body.data })
})
