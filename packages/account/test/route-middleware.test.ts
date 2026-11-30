import { describe, expect, it } from 'vitest'
import { withAppMiddleware } from '../src/route-middleware'

describe('withAppMiddleware', () => {
  it('adds the middleware when the rule has none', () => {
    expect(withAppMiddleware(undefined, 'account-preload')).toEqual({ 'account-preload': true })
  })

  it('keeps a single middleware name', () => {
    expect(withAppMiddleware('auth', 'account-preload')).toEqual({ 'account-preload': true, 'auth': true })
  })

  it('keeps a list of middleware names', () => {
    const merged = withAppMiddleware(['auth', 'onboarding'], 'account-preload')
    expect(merged).toEqual({ 'account-preload': true, 'auth': true, 'onboarding': true })
    expect(merged).not.toHaveProperty('0')
  })

  it('keeps the object form, an explicit false included', () => {
    expect(withAppMiddleware({ 'auth': true, 'account-preload': false }, 'account-preload'))
      .toEqual({ 'auth': true, 'account-preload': false })
  })
})
