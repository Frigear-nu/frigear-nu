import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPageLoading } from '../../src/runtime/shared/page-loading'

describe('createPageLoading', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const setup = () => {
    const seen: boolean[] = []
    return { seen, loading: createPageLoading(value => seen.push(value), 300) }
  }

  it('shows nothing for a page that is ready in time', () => {
    const { seen, loading } = setup()
    loading.start()
    vi.advanceTimersByTime(299)
    loading.end()
    vi.advanceTimersByTime(1000)
    expect(seen).not.toContain(true)
  })

  it('shows the skeleton until a slow page is there', () => {
    const { seen, loading } = setup()
    loading.start()
    vi.advanceTimersByTime(300)
    expect(seen).toEqual([true])
    loading.end()
    expect(seen).toEqual([true, false])
  })

  it('counts from the first tap when another page is opened meanwhile, and starts again after the end', () => {
    const { seen, loading } = setup()
    loading.start()
    vi.advanceTimersByTime(200)
    loading.start()
    vi.advanceTimersByTime(100)
    expect(seen).toEqual([true])
    loading.end()
    loading.start()
    vi.advanceTimersByTime(300)
    expect(seen).toEqual([true, false, true])
  })
})
