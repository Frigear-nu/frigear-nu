import { idParams } from '@frigear-nu/module-kit/server'
import type { FormAdminDto } from '../../../../types'
import { formPatch } from '../../utils/admin-schemas'

export default defineEventHandler(async (event): Promise<FormAdminDto> => {
  await authorize(event, 'forms:manage')
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const input = await readValidatedBody(event, formPatch.parse)
  await authorizeFormRecord(event, id)
  const before = input.status === undefined ? undefined : (await findFormById(id)).status
  const row = await patchForm(id, input)
  // Going live, and leaving it (back to a draft or archived): who opened or closed the form to the public.
  if (before !== undefined && before !== row.status && (before === 'published' || row.status === 'published')) {
    await recordAction(event, row.status === 'published' ? 'forms.form.published' : 'forms.form.unpublished', {
      target: { type: 'form', id: row.id, label: row.name, path: recordPath('forms', 'adminForm', row.id) },
      data: { from: before, to: row.status },
    })
  }
  return toAdminForm(row)
})
