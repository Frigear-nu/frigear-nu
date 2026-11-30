import { created, idParams } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { pairingSchema } from '../../schemas'

// A one-time code (and its QR) for a phone: `pair` hands it a token, `unlock` lets it change its channels. Shown once.
export default defineEventHandler(async (event) => {
  const { user } = await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { purpose } = await readValidatedBody(event, pairingSchema.parse)
  const device = await smsGetDeviceOr404(id)
  if (purpose === 'unlock') return created(event, await smsUnlockCode(event, device.id, Number(user.id)))
  return created(event, await smsCreatePairing(event, device.id, 'pair', Number(user.id)))
})
