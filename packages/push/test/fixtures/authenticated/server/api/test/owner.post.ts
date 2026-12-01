import type { PushDeviceOwner, PushOwnerMessage, RegisterDeviceInput } from '../../../../../../src/types'

type Body
  = | { action: 'register', owner: PushDeviceOwner, input: RegisterDeviceInput }
    | { action: 'list', owner: PushDeviceOwner }
    | { action: 'remove', owner: PushDeviceOwner, id?: string }
    | { action: 'send', message: PushOwnerMessage }

// Test-only: what a module that owns shared devices (sms) does with push's owner utils; push has no routes for them.
export default defineEventHandler(async (event) => {
  const body = await readBody<Body>(event)
  switch (body.action) {
    case 'register': return registerPushDeviceForOwner(event, body.owner, body.input)
    case 'list': return listPushDevicesOfOwner(body.owner)
    case 'remove': return removePushDevicesOfOwner(body.owner, body.id).then(() => ({ ok: true }))
    case 'send': return sendPushToOwners(event, body.message)
  }
})
