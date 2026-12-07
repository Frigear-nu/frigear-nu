import { created } from '@frigear-nu/module-kit/server'
import type { FormAdminDto } from '../../../../types'
import { formInput } from '../../utils/admin-schemas'

export default defineEventHandler(async (event): Promise<FormAdminDto> => {
  await authorize(event, 'forms:manage')
  const input = await readValidatedBody(event, formInput.parse)
  const row = await createForm(input)
  if (row.status === 'published') {
    await recordAction(event, 'forms.form.published', { target: { type: 'form', id: row.id, label: row.name, path: recordPath('forms', 'adminForm', row.id) }, data: { from: null, to: row.status } })
  }
  return created(event, toAdminForm(row))
})
