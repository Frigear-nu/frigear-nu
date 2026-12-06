import { db, schema } from '@nuxthub/db'
import { z } from 'zod'
import { created, idParams, uniqueCopySlug } from '@frigear-nu/module-kit/server'
import type { FormAdminDto } from '../../../../types'
import { newId } from '../../../utils'
import { formTypeSchema } from '../../utils/admin-schemas'

const TEMPLATE_SLUG = /-template$/
const TEMPLATE_NAME = /\s+template$/i

const bodySchema = z.object({
  /** What the copy is: `form` (default, "use template") or `template` ("save as template"). */
  type: formTypeSchema.default('form'),
}).default({ type: 'form' })

// Copies a form's name and definition into a new draft. Submissions, tokens, the password and secrets belong to the
// original and are not copied. A template copied into a form drops a `-template` / ` template` suffix from its slug
// and name (`contact-template` gives `contact`, or `contact-copy` when that is taken); a form saved as a template
// gets them added. A copy of the same type is `<slug>-copy` / `<name> (copy)`.
export default defineEventHandler(async (event): Promise<FormAdminDto> => {
  await authorize(event, 'forms:manage')
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { type } = await readValidatedBody(event, body => bodySchema.parse(body ?? undefined))
  const source = await authorizeFormRecord(event, id)

  const base = source.slug.replace(TEMPLATE_SLUG, '')
  const name = source.name.replace(TEMPLATE_NAME, '')
  const changes = source.type !== type
  const target = !changes ? source.slug : type === 'template' ? `${base}-template` : base
  const slug = changes && !(await findFormBySlug(target)) ? target : await uniqueCopySlug(target, findFormBySlug)
  const [row] = await db.insert(schema.forms).values({
    id: newId('frm'),
    slug,
    name: !changes ? `${source.name} (copy)` : type === 'template' ? `${name} template` : name,
    type,
    status: 'draft',
    definition: source.definition,
  }).returning()
  return created(event, toAdminForm(row!))
})
