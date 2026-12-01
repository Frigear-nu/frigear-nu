// A device route: `authorizeDevice` on the fixture's device permission, and what `allows` says for the caller.
export default defineEventHandler(async (event) => {
  const device = await authorizeDevice(event, 'events:device')
  const allowed: Record<string, boolean> = {}
  for (const permission of ['events:device', 'events:read', 'events:admin', 'account:delete']) {
    allowed[permission] = await allows(event, permission)
  }
  return { deviceId: device.deviceId, permissions: device.permissions, meta: device.meta, allows: allowed }
})
