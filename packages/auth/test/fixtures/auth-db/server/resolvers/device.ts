import type { H3Event } from 'h3'
import type { AuthDevicePrincipal } from '../../../../../src/runtime/types'

// A device resolver (`tokens.test.ts`, devices): `device_<id>` is a user-less device. Its list names its device
// permission plus a user permission and a wildcard, which auth must drop. `device_none` is no valid device.
export default async function resolveDevice(_event: H3Event, token: string): Promise<AuthDevicePrincipal | null> {
  const id = token.slice('device_'.length)
  if (!id || id === 'none') return null
  return { kind: 'device', deviceId: id, permissions: ['events:device', 'events:admin', '*'], meta: { label: `Phone ${id}` } }
}
