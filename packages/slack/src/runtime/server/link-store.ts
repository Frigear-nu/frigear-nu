import { db, schema } from '@nuxthub/db'
import { and, eq } from 'drizzle-orm'
import type { SlackLinkStore, SlackUserLink } from '../../types'
import type { slackUserLinks } from './db/links.sqlite'

// Imported only through `#slack/links` when linking is on, so an app without a database never loads `@nuxthub/db`.

type LinksTable = typeof slackUserLinks
type LinkRow = LinksTable['$inferSelect']

const table = (): LinksTable => (schema as unknown as { slackUserLinks: LinksTable }).slackUserLinks

const toLink = (row: LinkRow): SlackUserLink => ({
  enterpriseId: row.enterpriseId ?? null,
  teamId: row.teamId,
  slackUserId: row.slackUserId,
  userId: row.userId,
  source: row.source === 'oidc' ? 'oidc' : 'link',
  createdAt: row.createdAt,
})

export const slackDbLinkStore: SlackLinkStore = {
  async find(teamId, slackUserId) {
    const links = table()
    const [row] = await db.select().from(links).where(and(eq(links.teamId, teamId), eq(links.slackUserId, slackUserId))).limit(1)
    return row ? toLink(row) : null
  },
  async findByUser(userId) {
    const links = table()
    const rows = await db.select().from(links).where(eq(links.userId, userId))
    return rows.map(toLink)
  },
  async save(link) {
    const links = table()
    const values = { teamId: link.teamId, slackUserId: link.slackUserId, enterpriseId: link.enterpriseId, userId: link.userId, source: link.source }
    await db.insert(links).values(values).onConflictDoUpdate({
      target: [links.teamId, links.slackUserId],
      set: { enterpriseId: link.enterpriseId, userId: link.userId, source: link.source, createdAt: new Date() },
    })
  },
  async remove(teamId, slackUserId) {
    const links = table()
    const removed = await db.delete(links).where(and(eq(links.teamId, teamId), eq(links.slackUserId, slackUserId))).returning({ teamId: links.teamId })
    return removed.length > 0
  },
}
