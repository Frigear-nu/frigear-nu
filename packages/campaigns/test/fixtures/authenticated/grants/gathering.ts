import { z } from 'zod'
import { defineGrantKind } from '@frigear-nu/auth/grants'
import { campaignsTestGatheringGuests, campaignsTestGatherings } from '../server/utils/test-gatherings'

// The `gathering` grant kind of the test owner: its guests (test state). `members` never reads the request, so the
// deliver task resolves it with a system event.
export default defineGrantKind<{ kind: 'gathering', gatheringId: string }>('gathering', {
  schema: z.strictObject({ kind: z.literal('gathering'), gatheringId: z.string().min(1) }),
  matches: ({ user, grant }) => !!user && (campaignsTestGatherings.get(grant.gatheringId)?.guests ?? []).includes(Number(user.id)),
  members: ({ grants }) => campaignsTestGatheringGuests(grants.map(grant => grant.gatheringId)),
  validate: ({ grant }) => campaignsTestGatherings.has(grant.gatheringId) ? undefined : 'This gathering does not exist.',
})
