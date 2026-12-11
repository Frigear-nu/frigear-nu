import { verifySlackRequest } from 'slack-edge'
import { notConfigured } from '@frigear-nu/module-kit/server'
import { slackRequestOrigin, toSlackRequest } from '../request'
import { useSlackApp, useSlackConfig, useSlackStorage } from '../app'
import { createSlackExecutionContext, isSlackDuplicate, slackEventIdentity } from '../../utils/delivery'

// The one URL Slack calls for events, slash commands, interactivity and options. Fails closed: without a signing
// secret (and a bot token or OAuth credentials) it answers 501 before the body is read. slack-edge checks the signature
// and its timestamp (401 otherwise), acks within Slack's 3 seconds and hands lazy handlers to `waitUntil`.
export default defineEventHandler(async (event) => {
  const config = useSlackConfig()
  if (!config.signingSecret) throw notConfigured('Slack is not configured (missing NUXT_SLACK_SIGNING_SECRET).')
  if (!config.botToken && !(config.clientId && config.clientSecret)) {
    throw notConfigured('Slack is not configured (set NUXT_SLACK_BOT_TOKEN, or NUXT_SLACK_CLIENT_ID and NUXT_SLACK_CLIENT_SECRET).')
  }

  const rawBody = (await readRawBody(event, 'utf8')) ?? ''
  const headers = new Headers(getRequestHeaders(event) as Record<string, string>)

  // Slack's certificate check carries no signature and needs only a 200.
  if (rawBody.includes('ssl_check=')) {
    const params = new URLSearchParams(rawBody)
    if (params.get('ssl_check') === '1' && params.get('token')) return ''
  }
  // Checked here as well as in slack-edge, so nothing (the cached app, its origin, the retry store) is touched for a
  // request Slack did not sign.
  if (!await verifySlackRequest(config.signingSecret, headers, rawBody)) {
    setResponseStatus(event, 401)
    return 'Invalid signature'
  }

  // A retry of an event this app already took is acked and skipped.
  const identity = slackEventIdentity(rawBody, headers.get('content-type'))
  if (identity && await isSlackDuplicate(useSlackStorage(config), identity, headers.get('x-slack-retry-num'))) {
    setResponseStatus(event, 200)
    return ''
  }

  const origin = slackRequestOrigin(event, config)
  const app = useSlackApp(origin)
  const context = createSlackExecutionContext(event)
  const response = await app.run(toSlackRequest(origin, `${config.routeBase}/events`, 'POST', headers, rawBody), context)
  await context.settle()
  // An event no handler takes (a message no pattern matches, say) is still taken: a 404 would make Slack retry it.
  if (identity && response.status === 404) {
    setResponseStatus(event, 200)
    return ''
  }
  return response
})
