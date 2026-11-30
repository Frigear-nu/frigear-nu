import { describe, expect, it } from 'vitest'
import {
  deriveOperationWristbandKeys,
  hashOperationWristbandValue,
  openOperationWristbandValue,
  sealOperationWristbandValue,
} from '../../src/runtime/server/wristbands/operation-wristband-crypto'
import { isCurrentOperation } from '../../src/runtime/utils/status'

const context = { operationId: 'opr_a', field: 'number' } as const

describe('wristband sealing', () => {
  it('round-trips, never stores the plaintext and seals the same value differently each time', async () => {
    const keys = await deriveOperationWristbandKeys('a-test-only-secret-at-least-32-characters')
    const sealed = await sealOperationWristbandValue(keys, 'RF-1001', context)
    expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+$/)
    expect(sealed).not.toContain('RF-1001')
    expect(await sealOperationWristbandValue(keys, 'RF-1001', context)).not.toBe(sealed)
    expect(await openOperationWristbandValue(keys, sealed, context)).toBe('RF-1001')
  })

  it('does not open with another key, another operation or field, tampered or plain text', async () => {
    const keys = await deriveOperationWristbandKeys('a-test-only-secret-at-least-32-characters')
    const sealed = await sealOperationWristbandValue(keys, 'RF-1001', context)
    expect(await openOperationWristbandValue(await deriveOperationWristbandKeys('another-secret-at-least-32-characters!'), sealed, context)).toBeNull()
    expect(await openOperationWristbandValue(keys, sealed, { ...context, operationId: 'opr_b' })).toBeNull()
    expect(await openOperationWristbandValue(keys, sealed, { ...context, field: 'nfcUid' })).toBeNull()
    const [version, iv, data] = sealed.split('.') as [string, string, string]
    expect(await openOperationWristbandValue(keys, `${version}.${iv}.${data[0] === 'A' ? 'B' : 'A'}${data.slice(1)}`, context)).toBeNull()
    expect(await openOperationWristbandValue(keys, 'RF-1001', context)).toBeNull()
  })
})

describe('wristband hashes', () => {
  it('are stable for a key, and differ per operation, field and key', async () => {
    const keys = await deriveOperationWristbandKeys('a-test-only-secret-at-least-32-characters')
    const hash = await hashOperationWristbandValue(keys, 'opr_a', 'number', '1001')
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(await hashOperationWristbandValue(keys, 'opr_a', 'number', '1001')).toBe(hash)
    expect(await hashOperationWristbandValue(keys, 'opr_b', 'number', '1001')).not.toBe(hash)
    expect(await hashOperationWristbandValue(keys, 'opr_a', 'nfcUid', '1001')).not.toBe(hash)
    expect(await hashOperationWristbandValue(keys, 'opr_a', 'number', '1002')).not.toBe(hash)
    const other = await deriveOperationWristbandKeys('another-secret-at-least-32-characters!')
    expect(await hashOperationWristbandValue(other, 'opr_a', 'number', '1001')).not.toBe(hash)
  })
})

describe('isCurrentOperation', () => {
  const now = Date.parse('2030-07-01T12:00:00Z')
  it('counts planning and active operations that have not ended', () => {
    expect(isCurrentOperation({ status: 'planning', endsAt: null }, now)).toBe(true)
    expect(isCurrentOperation({ status: 'active', endsAt: new Date('2030-07-02T00:00:00Z') }, now)).toBe(true)
    expect(isCurrentOperation({ status: 'active', endsAt: '2030-07-02T00:00:00Z' }, now)).toBe(true)
  })

  it('leaves out operations that are over or ended', () => {
    expect(isCurrentOperation({ status: 'wrapped_up', endsAt: null }, now)).toBe(false)
    expect(isCurrentOperation({ status: 'archived', endsAt: null }, now)).toBe(false)
    expect(isCurrentOperation({ status: 'active', endsAt: new Date('2030-06-30T00:00:00Z') }, now)).toBe(false)
  })
})
