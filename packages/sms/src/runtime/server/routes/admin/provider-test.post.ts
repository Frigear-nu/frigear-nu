import { apiError, idParams } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { testSendSchema } from '../../schemas'

// Checks a provider's settings (its `verify`, when it has one) and sends a test message from one of its numbers.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, testSendSchema.parse)
  const provider = await smsGetProvider(id)
  const problem = await smsAdapterOf(provider.type)?.verify?.(provider)
  if (problem) throw apiError(400, 'provider_check_failed', problem)
  const numbers = (await smsListNumbers()).filter(number => number.providerId === id && number.canSend && number.enabled)
  const from = body.from ?? numbers[0]?.id
  if (!from) throw apiError(400, 'no_number', 'This provider has no number to send from.')
  const result = await sendSms({ to: body.to, body: body.body ?? 'Test message', from, failover: false, source: 'test', event })
  return result
})
