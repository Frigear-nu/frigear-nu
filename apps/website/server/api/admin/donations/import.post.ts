import { createHash } from 'node:crypto'
import { db, schema } from '@nuxthub/db'
import { chunkParams } from '@frigear-nu/module-kit/server'
import { z } from 'zod'
import { donationsAccess } from '#shared/donations-access'

const bodySchema = z.object({ csv: z.string().min(1).max(500_000) })

export default defineEventHandler(async (event) => {
  await authorize(event, donationsAccess.permissions.manage)
  const { csv } = await readValidatedBody(event, bodySchema.parse)
  const inputs = parseDonationsCsv(csv)
  await validateDonationOperations(inputs)

  // A retry can finish an interrupted batch without duplicating records. Count identical entries within the source so
  // a spreadsheet can still represent two separate donations of the same amount to the same recipient on one day.
  const occurrences = new Map<string, number>()
  const rows = inputs.map((input) => {
    const key = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    const occurrence = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, occurrence)
    return { id: `don_import_${key}_${occurrence}`, ...input }
  })

  let imported = 0
  // Each record has nine bound columns. Ten records per statement fit D1's 100-parameter limit.
  for (const chunk of chunkParams(rows, 10)) {
    const inserted = await db.insert(schema.donations).values(chunk)
      .onConflictDoNothing({ target: schema.donations.id }).returning({ id: schema.donations.id })
    imported += inserted.length
  }
  return { imported, skipped: rows.length - imported }
})
