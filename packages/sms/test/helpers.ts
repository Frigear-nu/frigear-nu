import { $fetch, fetch } from '@nuxt/test-utils/e2e'
import { expect } from 'vitest'
import { authApi } from '@frigear-nu/auth/api'
import type { FakeTwilioCall } from './fixtures/config/server/plugins/fake-twilio'
import type { RecordedHook } from './fixtures/config/server/plugins/hook-recorder'

export async function registerUser(name: string, email: string) {
  const response = await fetch(authApi.register, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'supersecret123' }),
  })
  expect(response.status, await response.clone().text()).toBe(201)
  const body = await response.json() as { user?: { id: number }, id?: number }
  return { cookie: response.headers.get('set-cookie')!, id: Number(body.user?.id ?? body.id), email }
}

export async function createToken(cookie: string, scopes: string[]) {
  const response = await fetch(authApi.me.tokens, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'test', scopes }),
  })
  expect(response.status, await response.clone().text()).toBe(201)
  return (await response.json() as { token: string }).token
}

export const twilioCalls = (reset = false) => $fetch<FakeTwilioCall[]>(`/api/test/calls${reset ? '?reset=1' : ''}`)
export const hooks = (reset = false) => $fetch<RecordedHook[]>(`/api/test/hooks${reset ? '?reset=1' : ''}`)
export const send = <T = Record<string, unknown>>(body: Record<string, unknown>) => $fetch<T>('/api/test/send', { method: 'POST', body })
