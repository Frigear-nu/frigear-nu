import type { H3Event } from 'h3'
import { findInboxLinks, replaceInboxLinks } from '../../utils/links'

// Soft integrations, set by the server plugins `module.ts` adds only when the other module is installed, so this
// module never names an auto-import of a module that may be missing.

/** Whether `userId` leads team `teamId` (`isTeamLead` of `@frigear-nu/teams`). */
export type InboxTeamLeadResolver = (event: H3Event, userId: string | number, teamId: string) => Promise<boolean>

let teamLeadResolver: InboxTeamLeadResolver | undefined

/** Set by the teams plugin. A host may set its own to decide who leads a team mailbox. */
export function setInboxTeamLeadResolver(resolver: InboxTeamLeadResolver | undefined): void {
  teamLeadResolver = resolver
}

/** Whether `userId` leads team `teamId`; always `false` without teams (or another resolver). */
export async function inboxIsTeamLead(event: H3Event, userId: string | number, teamId: string): Promise<boolean> {
  if (!teamLeadResolver) return false
  try {
    return await teamLeadResolver(event, userId, teamId)
  }
  catch (error) {
    console.error('[inbox] the team lead check failed, the user is not treated as a lead', error)
    return false
  }
}

/** The short URL to send instead of `url` (`findOrCreateShortLink` of `@frigear-nu/short-links`). */
export type InboxLinkShortener = (event: H3Event, url: string, ctx: { authorId: number }) => Promise<string>

let linkShortener: InboxLinkShortener | undefined

/** Set by the short-links plugin. A host may set its own shortener. */
export function setInboxLinkShortener(shortener: InboxLinkShortener | undefined): void {
  linkShortener = shortener
}

/**
 * `body` with each `http(s)` link swapped for its short URL. Without a shortener, or when shortening fails, the body
 * goes out as written: the links still work, they are only not counted.
 */
export async function inboxShortenLinks(event: H3Event, body: string, ctx: { authorId: number }): Promise<string> {
  if (!linkShortener) return body
  const shortener = linkShortener
  try {
    const urls = findInboxLinks(body)
    const pairs = await Promise.all(urls.map(async url => [url, await shortener(event, url, ctx)] as const))
    return replaceInboxLinks(body, new Map(pairs))
  }
  catch (error) {
    console.error('[inbox] could not shorten the links of a reply, it goes out as written', error)
    return body
  }
}
