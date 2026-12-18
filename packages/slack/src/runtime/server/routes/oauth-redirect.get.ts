import { notConfigured } from '@frigear-nu/module-kit/server'
import { SlackOAuthApp } from 'slack-edge'
import { slackRequestOrigin, toSlackRequest } from '../request'
import { isSlackOAuth, useSlackApp, useSlackConfig } from '../app'

// OAuth mode: Slack's redirect after an install. slack-edge checks the state (cookie and store), exchanges the code,
// stores the installation and calls `slack:installed`.
export default defineEventHandler(async (event) => {
  const config = useSlackConfig()
  if (!config.signingSecret || !isSlackOAuth(config)) throw notConfigured('Slack OAuth is not configured (set NUXT_SLACK_CLIENT_ID and NUXT_SLACK_CLIENT_SECRET).')
  const origin = slackRequestOrigin(event, config)
  const app = useSlackApp(origin)
  if (!(app instanceof SlackOAuthApp)) throw notConfigured('Slack OAuth is not configured.')
  const url = getRequestURL(event)
  return app.handleOAuthCallbackRequest(toSlackRequest(origin, `${config.routeBase}/oauth_redirect${url.search}`, 'GET', new Headers(getRequestHeaders(event) as Record<string, string>)))
})
