import type { H3Event } from 'h3'
import { forbidden, notConfigured } from '@frigear-nu/module-kit/server'
import { publishSlackDefaultHome, slackLinkSecret, useSlackConfig, useSlackLinkStore, useSlackStorage } from '../app'
import { slackRequestOrigin } from '../request'
import { createSlackExecutionContext } from '../../utils/delivery'
import { slackTemplate } from '../../utils/defaults'
import { SLACK_LINK_TOKEN_TTL_SECONDS, verifySlackLinkToken } from '../../utils/link-token'
import { consumeSlackLinkNonce } from '../../utils/stores'
import { linkSlackUser, sendSlackMessage, useSlackClient } from '../utils/slack'
import { slackAuth } from '#slack/auth'

// The connect flow of account linking. The App Home's button opens `GET <routeBase>/link?token=...` (a signed token
// naming the Slack user, valid 15 minutes). Signed out, it sends the person to the login page and back. Signed in, it
// shows what is about to be linked with a confirm button, so a link someone else sends cannot attach their Slack
// account to your app account unseen. The form posts back here with the session cookie (SameSite), which stores the
// link, burns the token and confirms in Slack.

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)

function page(event: H3Event, status: number, body: string) {
  setResponseStatus(event, status)
  setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseHeader(event, 'referrer-policy', 'no-referrer')
  setResponseHeader(event, 'content-security-policy', 'default-src \'none\'; style-src \'unsafe-inline\'; form-action \'self\'')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Slack</title>`
    + `<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5}button{font:inherit;padding:.5rem 1rem;cursor:pointer}</style>`
    + `</head><body>${body}</body></html>`
}

export default defineEventHandler(async (event) => {
  const config = useSlackConfig()
  const links = useSlackLinkStore(config)
  const secret = slackLinkSecret(config)
  if (!links || !secret || !slackAuth) throw notConfigured('Slack account linking is not configured.')

  const post = event.method === 'POST'
  const token = post ? (await readFormData(event)).get('token') : getQuery(event).token
  const appName = escapeHtml(config.manifest.name || 'App')
  const claims = await verifySlackLinkToken(secret, typeof token === 'string' ? token : null)
  if (!claims) return page(event, 400, `<p>${escapeHtml(slackTemplate(config.text.linkExpiredPage, { name: config.manifest.name || 'App' }))}</p>`)

  const principal = await slackAuth.getAuth(event)
  if (!principal || principal.kind !== 'session') {
    if (post) throw forbidden('Sign in first.')
    const url = getRequestURL(event)
    return sendRedirect(event, `${slackAuth.getLoginPath(event)}?redirect=${encodeURIComponent(`${url.pathname}${url.search}`)}`, 302)
  }

  if (!post) {
    const question = slackTemplate(escapeHtml(config.text.linkConfirmPage), {
      name: appName,
      slackUser: `<strong>${escapeHtml(claims.slackUserId)}</strong>`,
      team: escapeHtml(claims.teamId),
    })
    return page(event, 200, `<p>${question}</p><form method="post"><input type="hidden" name="token" value="${escapeHtml(token as string)}"><button type="submit">${escapeHtml(config.text.linkConfirmButton)}</button></form>`)
  }

  // A cross-site form post: browsers send Origin on POST.
  const origin = getRequestHeader(event, 'origin')
  if (origin && origin !== getRequestURL(event).origin && origin !== slackRequestOrigin(event, config)) throw forbidden('Cross-site request.')

  const userId = Number(principal.user.id)
  if (!Number.isSafeInteger(userId)) throw forbidden('This account cannot be linked.')
  if (!await consumeSlackLinkNonce(useSlackStorage(config), claims.nonce, SLACK_LINK_TOKEN_TTL_SECONDS)) {
    return page(event, 400, `<p>${escapeHtml(slackTemplate(config.text.linkExpiredPage, { name: config.manifest.name || 'App' }))}</p>`)
  }

  await linkSlackUser({ teamId: claims.teamId, slackUserId: claims.slackUserId, userId, enterpriseId: claims.enterpriseId ?? null })

  // Confirm in Slack (a DM and a fresh App Home) without holding up the page.
  const team = { teamId: claims.teamId, enterpriseId: claims.enterpriseId }
  const confirm = async () => {
    const text = slackTemplate(config.text.linkedMessage, { name: config.manifest.name || 'App' })
    if (text) await sendSlackMessage({ user: claims.slackUserId, text, ...team })
    if (config.defaults.appHome) {
      await publishSlackDefaultHome(await useSlackClient(team), { userId: claims.slackUserId, ...team, origin: slackRequestOrigin(event, config) })
    }
  }
  const context = createSlackExecutionContext(event)
  context.waitUntil(confirm())
  await context.settle()

  return page(event, 200, `<p>${escapeHtml(slackTemplate(config.text.linkDonePage, { name: config.manifest.name || 'App' }))}</p>`)
})
