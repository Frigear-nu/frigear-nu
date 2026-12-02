import { afterEach, describe, expect, it, vi } from 'vitest'
import { postToSlack } from '../src/runtime/server/utils/slack'

const webhook = 'https://hooks.slack.com/services/TEAM/CHANNEL/test-hook'

afterEach(() => vi.unstubAllGlobals())

describe('Slack incoming webhooks', () => {
  it('posts the payload without following redirects', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetch)

    await postToSlack(webhook, { text: 'Payment failed' })
    expect(fetch).toHaveBeenCalledWith(new URL(webhook), expect.objectContaining({
      method: 'POST',
      body: '{"text":"Payment failed"}',
      redirect: 'error',
    }))
  })

  it('rejects other origins and keeps the webhook URL out of errors', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error(webhook))
    vi.stubGlobal('fetch', fetch)

    await expect(postToSlack('https://hooks.slack.com.example.test/services/TEAM/CHANNEL/test-hook', { text: 'test' }))
      .rejects.toThrow('Invalid Slack incoming webhook URL.')
    expect(fetch).not.toHaveBeenCalled()
    await expect(postToSlack(webhook, { text: 'test' })).rejects.toThrow(/^Slack incoming webhook request failed\.$/)
  })
})
