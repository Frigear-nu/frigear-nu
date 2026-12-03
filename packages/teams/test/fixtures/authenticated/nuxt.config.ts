import { fileURLToPath } from 'node:url'
import { addRole, setRoleProvider } from '@frigear-nu/auth/utils'
import TeamsModule from '../../../src/module'

export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    '@nuxthub/core',
    '@frigear-nu/users',
    '@frigear-nu/menu',
    '@frigear-nu/widget',
    '@frigear-nu/admin',
    TeamsModule,
    // Roles without `@frigear-nu/authorization`: a provider reading the test user's email (see `server/roles/provider.ts`),
    // and a small role chain: `supervisor` inherits `member`. `coordinator` is this host's own role: it
    // names `teams:manage` and `teams:pii` (the module grants them to `admin` only); `wild` holds `teams:*` only.
    (_options, nuxt) => {
      addRole(nuxt, { name: 'member', label: 'Member', grant: [] })
      addRole(nuxt, { name: 'supervisor', label: 'Supervisor', grant: [], inherit: ['member'] })
      addRole(nuxt, { name: 'coordinator', label: 'Coordinator', grant: ['teams:manage', 'teams:pii'] })
      addRole(nuxt, { name: 'wild', label: 'Wildcard staff', grant: ['teams:*'] })
      setRoleProvider(nuxt, { path: fileURLToPath(new URL('./server/roles/provider', import.meta.url)) })
    },
  ],
  pages: true,
  runtimeConfig: {
    // The seed password of the `db:seed` test is derived from it (no FRIGEAR_SEED_PASSWORD).
    appSecret: 'a-test-only-app-secret-at-least-32-characters',
    session: {
      password: 'a-test-only-session-password-at-least-32-chars',
    },
  },
  hub: {
    db: {
      dialect: 'sqlite',
      driver: 'libsql',
      applyMigrationsDuringBuild: false,
    },
    kv: true,
    // Uploaded project images and page body images (`teams.imageUpload`).
    blob: true,
  },
  teams: {
    imageUpload: true,
    settings: { pages: { admin: true, adminTeam: true, adminProjects: true, adminProject: true } },
    // Seeded on the first request (fixture-only data): one public crew, one team that stays private, and one public project.
    seed: {
      enabled: true,
      teams: [
        { slug: 'seeded-crew', kind: 'crew', name: { en: 'Seeded crew' }, public: true, contactEmail: 'crews@example.test' },
        { slug: 'seeded-hidden', name: 'Seeded hidden team' },
      ],
      projects: [
        { slug: 'seeded-project', name: { en: 'Seeded project' }, public: true, contactEmail: 'projects@example.test' },
      ],
    },
    // The app's own kinds next to the shipped `default` ladder: a `bar` ladder led from `lead`, a kind nobody leads, and
    // a `crew` kind listed in a public section of its own (`/crews`).
    ladders: {
      bar: {
        roles: [
          { key: 'volunteer', label: 'Volunteer' },
          { key: 'bartender', label: 'Bartender' },
          { key: 'lead', label: 'Lead' },
          { key: 'coordinator', label: 'Coordinator' },
        ],
        leadFrom: 'lead',
      },
      firstaid: { roles: [{ key: 'helper', label: 'Helper' }, { key: 'medic', label: 'Medic' }] },
      crew: {
        label: { en: 'Crew', da: 'Crew' },
        section: { path: 'crews', label: { en: 'Crews', da: 'Crews' }, itemLabel: { en: 'Crew', da: 'Crew' } },
        roles: [{ key: 'member', label: 'Member' }, { key: 'lead', label: 'Lead' }],
        leadFrom: 'lead',
      },
    },
  },
})
