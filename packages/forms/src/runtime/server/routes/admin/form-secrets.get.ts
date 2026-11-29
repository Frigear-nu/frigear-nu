import { idParams } from '@frigear-nu/module-kit/server'
import type { FormSecretsDto } from '../../../../types'

// Names and sources only; secret values never leave the server.
export default defineEventHandler(async (event): Promise<FormSecretsDto> => {
  await authorize(event, 'forms:manage')
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const form = await authorizeFormRecord(event, id)
  return describeFormSecrets(event, form.id)
})
