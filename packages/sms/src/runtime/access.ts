import { defineAccess } from '@frigear-nu/auth/access'

// What SMS adds to access control, registered in `module.ts` (`registerAccess`).
//
// - `system-admin:*`: the system settings of the admin (providers, numbers, phones, the message log). `:write` is
//   session only: it stores provider secrets and mints phone credentials.
// - `sms:broadcast`: the light mass send of the admin.
// - `sms:pair`: pair a phone (and unlock its settings) as a signed-in admin, also from the phone app through OAuth
//   (the `sms-pair` scope), so the app never keeps the admin's sign-in.
// - `sms:send-numbers`: the numbers a message can go out from, for a "From" picker in other modules (campaigns).
// - `sms:device`: what a paired phone's token holds. Devices only: no role or user ever holds it.
export const smsAccess = defineAccess('sms', {
  permissions: {
    'system-admin:access': { label: 'Open the system settings', description: 'See the system settings area of the admin.', grantTo: ['admin'] },
    'system-admin:read': { label: 'Read the system settings', description: 'See SMS providers, numbers, phones and the message log.', grantTo: ['admin'] },
    'system-admin:write': { label: 'Change the system settings', description: 'Add and change SMS providers, numbers and phones, and pair phones.', grantTo: ['admin'], sessionOnly: true },
    'broadcast': { label: 'Send SMS to groups', description: 'Send a text message to roles, teams or operations from the admin.', grantTo: ['admin'] },
    'send-numbers': { label: 'See the send numbers', description: 'See the numbers a text message can go out from, to pick one (in a campaign, for example).', grantTo: ['admin'] },
    'pair': { label: 'Pair SMS phones', description: 'Pair a phone as an SMS gateway and unlock its settings.', grantTo: ['admin'] },
    'device': { label: 'Act as a paired SMS phone', description: 'Send and receive text messages for the server.', device: true },
  },
  scopes: {
    'sms-pair': {
      label: 'Pair SMS phones',
      description: 'Pair this phone as an SMS gateway and change its settings.',
      icon: 'i-lucide-smartphone',
      permissions: ['sms:pair'],
    },
  },
})
