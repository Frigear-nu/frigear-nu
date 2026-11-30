import type { schema } from '@nuxthub/db'

type FormRow = typeof schema.forms.$inferSelect

// Test policy: staff on `@scoped.test` may only manage the forms whose slug starts with `scoped-`. Policies of
// `forms:manage` and `forms:credentials` always receive the form row, also when the route acts on a submission,
// token, password or secret.
const scoped = ({ user, record }: { user: { email?: unknown }, record?: FormRow }) => {
  if (!String(user.email).endsWith('@scoped.test')) return undefined
  return typeof record?.slug === 'string' && record.slug.startsWith('scoped-')
}

export default [
  definePolicy<FormRow>('forms:manage', scoped),
  definePolicy<FormRow>('forms:credentials', scoped),
]
