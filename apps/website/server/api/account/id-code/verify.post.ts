import { z } from 'zod'
import { verifyIdCode } from '../../../utils/id-code'
import type { IdCodeRuntimeConfig } from '../../../utils/id-code'
import { toFrigearIdVerification } from '../../../utils/frigear-id'
import { assertFrigearIdLookup, isFrigearIdNumber } from '../../../utils/frigear-id-lookup'

const verifyBody = z.object({ code: z.string().trim().min(1).max(4096) })

// `POST /api/account/id-code/verify` with `{ code }` (`frigear-id:verify`: crew and up): who a scanned Frigear ID
// belongs to (`FrigearIdVerification`). The code is `urn:frigear:id:<jwt>` or the bare JWT. 400 `invalid_code` when it
// is malformed or not signed by this site, 410 `expired` past its 60 seconds, 404 when the account no longer exists.
// The code may also be a typed Frigear ID number (the user id under the QR code), for those who hold
// `operation-wristbands:pii` (wristband staff); anyone else gets 403 `scan_required` and scans the QR code.
export default defineEventHandler(async (event) => {
  await authorize(event, 'frigear-id:verify')
  const { code } = await readValidatedBody(event, verifyBody.parse)
  if (isFrigearIdNumber(code)) {
    await assertFrigearIdLookup(event)
    return toFrigearIdVerification(event, String(Number(code)))
  }
  const verified = await verifyIdCode(useRuntimeConfig(event) as IdCodeRuntimeConfig, code, getRequestURL(event).origin)
  return toFrigearIdVerification(event, verified.userId)
})
