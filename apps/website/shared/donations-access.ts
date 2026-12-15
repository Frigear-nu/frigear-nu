import { defineAccess } from '@frigear-nu/auth/access'

export const donationsAccess = defineAccess('donations', {
  i18n: 'donationsAdmin',
  permissions: {
    manage: {
      label: 'Manage donation records',
      description: 'Record donations to other organisations and choose which ones appear on the website.',
      grantTo: ['admin'],
    },
  },
})
