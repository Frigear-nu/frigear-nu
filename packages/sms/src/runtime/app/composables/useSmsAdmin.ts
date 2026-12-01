import type {
  SendSmsResult,
  SmsBroadcastDto,
  SmsBroadcastInput,
  SmsBroadcastPreviewDto,
  SmsBroadcastAudience,
  SmsDeviceDto,
  SmsDeviceInput,
  SmsNumberDto,
  SmsNumberInput,
  SmsPairingDto,
  SmsPairingPurpose,
  SmsProviderDto,
  SmsProviderInput,
  SmsProviderTypeDto,
} from '../../../types'
import { smsApi } from '../../utils/api'
import type { ComputedRef, Ref } from 'vue'
import { $fetch, computed, useFetch } from '#imports'

/** `useFetch` keys of the admin lists: `refreshNuxtData(SMS_KEYS.providers)` reloads one from anywhere. */
export const SMS_KEYS = {
  providers: 'sms:providers',
  providerTypes: 'sms:provider-types',
  numbers: 'sms:numbers',
  devices: 'sms:devices',
  messages: 'sms:messages',
  broadcasts: 'sms:broadcasts',
} as const

/** The admin endpoints as plain calls (no refresh). */
export const smsAdminApi = {
  createProvider: (input: SmsProviderInput) => $fetch<SmsProviderDto>(smsApi.admin.providers, { method: 'POST', body: input }),
  updateProvider: (id: string, patch: Partial<Omit<SmsProviderInput, 'type'>>) => $fetch<SmsProviderDto>(smsApi.admin.provider(id), { method: 'PATCH', body: patch }),
  removeProvider: (id: string) => $fetch(smsApi.admin.provider(id), { method: 'DELETE' }),
  testProvider: (id: string, body: { to: string, body?: string, from?: string }) => $fetch<SendSmsResult>(smsApi.admin.providerTest(id), { method: 'POST', body }),
  createNumber: (input: SmsNumberInput) => $fetch<SmsNumberDto>(smsApi.admin.numbers, { method: 'POST', body: input }),
  updateNumber: (id: string, patch: Partial<SmsNumberInput> & { number?: string | null }) => $fetch<SmsNumberDto>(smsApi.admin.number(id), { method: 'PATCH', body: patch }),
  removeNumber: (id: string) => $fetch(smsApi.admin.number(id), { method: 'DELETE' }),
  createDevice: (input: SmsDeviceInput) => $fetch<SmsDeviceDto>(smsApi.admin.devices, { method: 'POST', body: input }),
  updateDevice: (id: string, patch: Partial<SmsDeviceInput>) => $fetch<SmsDeviceDto>(smsApi.admin.device(id), { method: 'PATCH', body: patch }),
  removeDevice: (id: string) => $fetch(smsApi.admin.device(id), { method: 'DELETE' }),
  pairing: (id: string, purpose: SmsPairingPurpose) => $fetch<SmsPairingDto>(smsApi.admin.devicePairing(id), { method: 'POST', body: { purpose } }),
  revokeDevice: (id: string) => $fetch<SmsDeviceDto>(smsApi.admin.deviceRevoke(id), { method: 'POST' }),
  previewBroadcast: (audience: SmsBroadcastAudience) => $fetch<SmsBroadcastPreviewDto>(smsApi.admin.broadcastPreview, { method: 'POST', body: { audience } }),
  sendBroadcast: (input: SmsBroadcastInput) => $fetch<SmsBroadcastDto>(smsApi.admin.broadcasts, { method: 'POST', body: input }),
}

/** An admin list: its rows, its state, and whether the viewer may not see it. Awaitable. */
export type SmsAdminList<T> = {
  items: ComputedRef<T[]>
  data: Ref<T[] | undefined>
  status: Ref<'idle' | 'pending' | 'success' | 'error'>
  error: Ref<{ statusCode?: number, message?: string } | undefined | null>
  loading: ComputedRef<boolean>
  forbidden: ComputedRef<boolean>
  refresh: () => Promise<void>
}

function list<T>(url: string, key: string): SmsAdminList<T> & Promise<SmsAdminList<T>> {
  const fetched = useFetch<T[]>(url, { key, default: () => [] })
  const { data, status, error, refresh } = fetched
  const items = computed(() => data.value ?? [])
  const loading = computed(() => status.value === 'pending' && !items.value.length)
  const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)
  const api: SmsAdminList<T> = { items, data: data as Ref<T[] | undefined>, status, error: error as SmsAdminList<T>['error'], loading, forbidden, refresh: () => refresh() }
  return Object.assign(fetched.then(() => api), api)
}

/** Config and database providers. Awaitable. */
export const useSmsProviders = () => list<SmsProviderDto>(smsApi.admin.providers, SMS_KEYS.providers)
/** The provider types with their settings. Awaitable. */
export const useSmsProviderTypes = () => list<SmsProviderTypeDto>(smsApi.admin.providerTypes, SMS_KEYS.providerTypes)
/** Every number (config, API, phone lines). Awaitable. */
export const useSmsNumbers = () => list<SmsNumberDto>(smsApi.admin.numbers, SMS_KEYS.numbers)
/** Paired phones. Awaitable. */
export const useSmsDevices = () => list<SmsDeviceDto>(smsApi.admin.devices, SMS_KEYS.devices)
