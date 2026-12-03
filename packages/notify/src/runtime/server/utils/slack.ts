type SlackMessage = {
  text: string
  blocks?: Record<string, unknown>[]
  mrkdwn?: boolean
  unfurl_links?: boolean
  unfurl_media?: boolean
}

/** Posts to a Slack incoming webhook. Errors never include the secret URL. */
export async function postToSlack(webhookUrl: string, message: SlackMessage): Promise<void> {
  const url = URL.parse(webhookUrl)
  if (!url || !['https://hooks.slack.com', 'https://hooks.slack-gov.com'].includes(url.origin)
    || url.username || url.password || url.search || url.hash
    || !/^\/services\/[\w-]+\/[\w-]+\/[\w-]+$/.test(url.pathname)) {
    throw new Error('Invalid Slack incoming webhook URL.')
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(message),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
  }
  catch {
    throw new Error('Slack incoming webhook request failed.')
  }
  if (!response.ok) throw new Error(`Slack incoming webhook returned HTTP ${response.status}.`)
}
