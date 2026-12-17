import type { H3Event } from 'h3'
import type { SlackRuntimeConfig } from '../../types'

/**
 * The public origin: `appUrl` when set (set it in production, and behind proxies), else the request's own. Forwarded
 * headers are not trusted: the origin ends up in the links the App Home shows.
 */
export function slackRequestOrigin(event: H3Event, config: SlackRuntimeConfig): string {
  if (config.appUrl) return config.appUrl.replace(/\/+$/, '')
  return getRequestURL(event).origin
}

/**
 * A web `Request` for slack-edge, at the path its routes expect (`path` may carry a query). The body is the raw body
 * already read, so the signature is checked on exactly what Slack sent.
 */
export function toSlackRequest(origin: string, path: string, method: 'GET' | 'POST', headers: Headers, body?: string): Request {
  const clean = new Headers(headers)
  // Content-Length and encodings describe the original transfer, not this body.
  clean.delete('content-length')
  clean.delete('transfer-encoding')
  clean.delete('content-encoding')
  return new Request(new URL(path, `${origin}/`), { method, headers: clean, ...(method === 'POST' ? { body: body ?? '' } : {}) })
}
