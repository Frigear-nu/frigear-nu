import { defineAccess } from './access'

// The demo data permission, registered only in builds that get the seed (`isSeedEnabled`: development, and preview
// builds with `NUXT_SEED_ENABLED=1`). Seeding writes users that share one password, so it is session only.
export const seedAccess = defineAccess('seed', {
  i18n: 'auth.seed',
  permissions: {
    run: {
      label: 'Seed demo data',
      description: 'Write and remove the generated demo data (development and preview builds only).',
      sessionOnly: true,
      grantTo: ['admin'],
    },
  },
})
