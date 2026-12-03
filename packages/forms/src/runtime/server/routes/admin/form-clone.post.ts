import { db, schema } from '@nuxthub/db'
import { created, idParams, uniqueCopySlug } from '@frigear-nu/module-kit/server'
import type { FormAdminDto } from '../../../../types'
import { newId } from '../../../utils'

const TEMPLATE_SLUG = /-template$/
const TEMPLATE_NAME = /\s+template$/i

// Copies a form's name and definition into a new draft. Submissions, tokens, the password and secrets
// belong to the original and are not copied. A template (slug ending in `-template`, e.g. a form managed in
// nuxt.config) copies to its slug and name without the suffix: `contact-template` gives `contact`, or `contact-copy`
// when that is taken.
export default defineEventHandler(async (event): Promise<FormAdminDto> => {
  await authorize(event, 'forms:manage')
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const source = await authorizeFormRecord(event, id)

  const template = TEMPLATE_SLUG.test(source.slug)
  const base = source.slug.replace(TEMPLATE_SLUG, '')
  const slug = template && !(await findFormBySlug(base)) ? base : await uniqueCopySlug(base, findFormBySlug)
  const [row] = await db.insert(schema.forms).values({
    id: newId('frm'),
    slug,
    name: template ? source.name.replace(TEMPLATE_NAME, '') : `${source.name} (copy)`,
    status: 'draft',
    definition: source.definition,
  }).returning()
  return created(event, toAdminForm(row!))
})
