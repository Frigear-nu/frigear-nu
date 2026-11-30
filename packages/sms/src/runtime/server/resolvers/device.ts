import type { H3Event } from 'h3'
import type { AuthDevicePrincipal } from '@frigear-nu/auth/utils'
import { smsDeviceOfToken } from '../utils/sms-devices'

// The bearer resolver of paired phones (`addAuthResolver`, prefix `smd_`): the token's SHA-256 names the phone. A phone
// holds `sms:device` and nothing else; `authorize` answers 403 for it everywhere, so its routes use `authorizeDevice`.
export default async function resolveSmsDevice(_event: H3Event, token: string): Promise<AuthDevicePrincipal | null> {
  const device = await smsDeviceOfToken(token)
  if (!device) return null
  return { kind: 'device', deviceId: device.id, permissions: ['sms:device'], meta: { name: device.name, platform: device.platform } }
}
