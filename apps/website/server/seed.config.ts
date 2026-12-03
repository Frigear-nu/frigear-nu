// The website's demo data (`@frigear-nu/module-kit` seeding): read by `nuxt task run db:seed` in development and by
// Admin > Settings > Demo data on PR previews. Never part of a production build (no NUXT_SEED_ENABLED there). All of
// it is fictional: an invented summer festival and Christmas bar, invented venues, and people with generated names
// on the reserved example.test domain. Content lives in `./seed/*`; roles, team kinds and team roles must be the ones
// `nuxt.config.ts` configures (`authorization.roles`, `teams.ladders`), which `test/seed.test.ts` checks.
import { defineSeedConfig } from '@frigear-nu/module-kit/seed'
import { crewForm } from './seed/crew-form'
import { helpCategories, helpChecklists } from './seed/help'
import { operationItems } from './seed/operations'

export default defineSeedConfig({
  locales: ['da', 'en'],
  size: 'demo',
  phone: { prefix: '+45', undialable: '0' },
  // Fixed logins (`<key>@example.test`), all sharing the one seed password (FRIGEAR_SEED_PASSWORD, else derived from
  // NUXT_APP_SECRET). `team` / `teamRole`: the crew persona is a bartender on the first bar team of each operation.
  personas: [
    { key: 'admin', name: 'Demo Admin', roles: ['admin'] },
    { key: 'coordinator', name: 'Demo Coordinator', roles: ['coordinator'] },
    { key: 'crew', name: 'Demo Crew', roles: ['crew'], team: 'bar', teamRole: 'bartender' },
    { key: 'member', name: 'Demo Member', roles: ['member'] },
    { key: 'partner', name: 'Demo Partner', roles: ['partner'] },
  ],
  modules: {
    operations: { items: operationItems },
    teams: {
      // The website's operation teams are bar teams (`crew.defaultTeamKind`): volunteer, bartender, ba, coordinator.
      kind: 'bar',
      perOperation: {
        festival: [
          { key: 'bar-nord', name: { da: 'Bar Nord', en: 'Bar Nord' } },
          { key: 'bar-syd', name: { da: 'Bar Syd', en: 'Bar Syd' } },
          { key: 'runners', name: { da: 'Runners', en: 'Runners' } },
          { key: 'build', name: { da: 'Opbygning', en: 'Build' } },
        ],
        xmas: [{ key: 'bar', name: { da: 'Bar', en: 'Bar' } }],
      },
      projects: {
        perOperation: {
          festival: [
            {
              key: 'bar-build-out',
              name: { da: 'Barerne bygges', en: 'Building the bars' },
              description: { da: 'Opbygning af Bar Nord og Bar Syd før festivalen.', en: 'Building Bar Nord and Bar Syd before the festival.' },
              teams: ['build', 'bar-nord', 'bar-syd'],
            },
            {
              key: 'deposit-cups',
              name: { da: 'Pantkrus', en: 'Deposit cups' },
              description: { da: 'Runnerne samler krus ind og bringer dem tilbage til barerne.', en: 'The runners collect cups and bring them back to the bars.' },
              teams: ['runners', 'bar-syd'],
            },
          ],
          xmas: [],
        },
        platform: [],
      },
    },
    crew: { form: crewForm },
    shifts: {
      // UTC: about 11-16, 16-21 and 21-24 in Danish winter time.
      slots: [{ start: '10:00', end: '15:00' }, { start: '15:00', end: '20:00' }, { start: '20:00', end: '23:00' }],
    },
    help: { categories: helpCategories, checklists: helpChecklists },
    inbox: {
      // Coordinators hold `inbox:assign` and `inbox:hide` (`authorization.roles`) and read the mailboxes through their
      // grants; admins read every mailbox (`inbox:manage`). One thread is hidden below admin, so coordinators do not see it.
      staffRoles: ['admin', 'coordinator'],
      hiddenRole: 'admin',
      // The website configures no mailboxes in nuxt.config.ts (`inbox.mailboxes: []`; staff create them, or
      // NUXT_INBOX_MAILBOXES), and receives email (`inbox.email.inbound`) and the contact form. Addresses are
      // `demo.<key>@example.test`; the first bar team of the festival also gets a mailbox its leads read.
      mailboxes: [
        {
          key: 'volunteers',
          name: { da: 'Frivillige', en: 'Volunteers' },
          grants: ['role:coordinator'],
          channels: ['email', 'form'],
        },
        {
          key: 'contact',
          name: { da: 'Kontakt', en: 'Contact' },
          grants: ['role:coordinator'],
          channels: ['email'],
        },
      ],
    },
    // Every persona has a registered phone; about half of the other users do, a few of them revoked. Tokens are fake
    // (`seed-<hex>`), and nothing is sent.
    push: { devices: 0.5, revoked: 0.1 },
  },
})
