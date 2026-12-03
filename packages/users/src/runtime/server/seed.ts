import { schema } from '@nuxthub/db'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedPersona } from '@frigear-nu/module-kit/seed'
import { z } from 'zod'
import { USER_PHONE_PATTERN } from '../utils/phone'
import { userSearchTextOf } from './utils/user-search'
import type { UsersSeedPersona, UsersSeedServices } from '../../types'

/** The personas of an app without a seed config (or without `personas`): neutral, no organisation in them. */
export const USERS_SEED_DEFAULT_PERSONAS: SeedPersona[] = [
  { key: 'admin', name: 'Demo Admin', roles: ['admin'] },
  { key: 'member', name: 'Demo Member' },
]

const counts = z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) })

// People: the app's personas (fixed logins, `ctx.login`) and filler users with generated names. Every email is on the
// seed's reserved domain; phone numbers only when the app's seed config sets `phone` (a package has no country).
// auth's seed adds the password and verification, authorization's the personas' roles.
export default defineSeed({
  name: 'users',
  tables: [schema.users],
  skip: ['account_email_changes', 'user_terms_acceptances'],
  settings: z.object({
    /** Generated users next to the personas. */
    filler: counts.default({ small: 12, demo: 55 }),
    /** The share of filler users with a phone number (with `phone` in the seed config). */
    phoneShare: z.number().min(0).max(1).default(0.8),
  }),
  services: (): UsersSeedServices => {
    const personas = new Map<string, UsersSeedPersona>()
    return {
      personas: () => [...personas.values()],
      persona: (key) => {
        const persona = personas.get(key)
        if (!persona) throw new Error(`[users] no seeded persona "${key}" (personas: ${[...personas.keys()].join(', ') || 'none'}).`)
        return persona
      },
      addPersona: (persona) => {
        personas.set(persona.key, persona)
      },
    }
  },
  plan(ctx, settings) {
    const personas = ctx.config.personas ?? USERS_SEED_DEFAULT_PERSONAS
    const keys = new Set<string>()
    const locales = ctx.locales.length ? ctx.locales : ['en']

    for (const persona of personas) {
      if (!persona.key || keys.has(persona.key)) throw new Error(`[users] persona keys must be set and unique (got ${JSON.stringify(persona.key)}).`)
      keys.add(persona.key)
      const name = persona.name ?? ctx.faker.person.fullName()
      const email = ctx.email(persona.key)
      const createdAt = ctx.at('-120d')
      const user = ctx.row(schema.users, {
        id: ctx.userId(),
        name,
        searchText: userSearchTextOf({ name }),
        email,
        phone: ctx.config.phone ? ctx.phone() : null,
        locale: locales[0],
        createdAt,
        updatedAt: createdAt,
      })
      ctx.login(persona.key, email)
      ctx.services.users.addPersona({
        key: persona.key,
        roles: [...new Set(persona.roles ?? [])],
        config: persona,
        user: { id: user.id!, email, name, createdAt },
      })
    }

    for (let index = 0; index < ctx.count(settings.filler); index++) {
      const firstName = ctx.faker.person.firstName()
      const name = `${firstName} ${ctx.faker.person.lastName()}`
      const nickname = ctx.rng.chance(0.15) ? firstName.slice(0, Math.max(3, Math.ceil(firstName.length / 2))) : null
      const createdAt = ctx.at(-ctx.rng.int(1, 400))
      const edited = ctx.at(ctx.rng.int(0, 30), createdAt)
      ctx.row(schema.users, {
        id: ctx.userId(),
        name,
        nickname,
        searchText: userSearchTextOf({ name, nickname }),
        email: ctx.email(name),
        phone: ctx.config.phone && ctx.rng.chance(settings.phoneShare) ? ctx.phone() : null,
        photoOptOut: ctx.rng.chance(0.05),
        tagOptOut: ctx.rng.chance(0.08),
        locale: ctx.rng.chance(0.75) ? locales[0] : ctx.rng.pick(locales),
        createdAt,
        updatedAt: edited > ctx.now ? ctx.now : edited,
      })
    }
  },
  validate(plan) {
    const errors: string[] = []
    for (const user of plan.rows(schema.users)) {
      if (user.phone && !USER_PHONE_PATTERN.test(user.phone)) errors.push(`users ${user.email}: phone ${JSON.stringify(user.phone)} does not match USER_PHONE_PATTERN.`)
    }
    return errors
  },
})
