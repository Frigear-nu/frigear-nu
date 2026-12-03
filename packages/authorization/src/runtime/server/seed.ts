import { schema } from '@nuxthub/db'
import { defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type {} from '@frigear-nu/users'

// The personas' global roles (`defineSeedConfig({ personas: [{ key, roles }] })`), stored as an admin would assign
// them: `authorization_user_roles` rows with `source: 'manual'`. `users.role` keeps its default `user`. Filler users
// get no stored role; default and `auto` roles apply to them as to anyone.
export default defineSeed({
  name: 'authorization',
  dependsOn: ['users'],
  tables: [schema.authorizationUserRoles],
  skip: ['authorization_meta'],
  cleanup: {
    // A composite key: the rows are found by their seeded user ids.
    match: [matchSeedRows(schema.authorizationUserRoles, (table, seed) => seed.marked(table.userId))],
  },
  plan(ctx) {
    for (const persona of ctx.services.users.personas()) {
      for (const role of persona.roles) {
        ctx.row(schema.authorizationUserRoles, {
          userId: persona.user.id,
          role,
          source: 'manual',
          grantedBy: null,
          createdAt: persona.user.createdAt,
        })
      }
    }
  },
  validate(plan) {
    return plan.rows(schema.authorizationUserRoles)
      .filter(row => typeof row.role !== 'string' || !row.role.trim())
      .map(row => `authorization_user_roles: user ${row.userId} has an empty role name.`)
  },
})
