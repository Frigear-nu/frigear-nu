import { defineAccess } from '@frigear-nu/auth/access'

export const assemblyAccess = defineAccess('assembly', {
  permissions: {
    read: {
      label: 'Read general assembly applications',
      description: 'Read published funding applications and board candidacies with an active membership.',
      implicit: true,
      sessionOnly: true,
    },
  },
})
