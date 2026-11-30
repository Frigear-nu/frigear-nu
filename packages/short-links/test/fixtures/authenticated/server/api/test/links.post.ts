import type { CreateShortLinkInput } from '../../../../../../src/types'

// Makes links through the server utils, the way another module would (fixture only). `{ links }` makes many at once,
// `{ reuse: input }` finds or makes one (`findOrCreateShortLink`), `{ disable: owner }` disables and `{ delete: owner }`
// deletes an owner's links. Answers the links with their short URLs.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ links?: CreateShortLinkInput[], disable?: { module: string, refId?: string | null }, delete?: { module: string, refId?: string | null }, subject?: string, reuse?: Omit<CreateShortLinkInput, 'code'> }>(event)
  if (body.delete) return { deleted: await deleteShortLinks(body.delete) }
  if (body.disable) return { disabled: await disableShortLinks(body.disable) }
  if (body.reuse) {
    const link = await findOrCreateShortLink(body.reuse)
    return { ...link, shortUrl: shortLinkUrl(link) }
  }
  const links = await createShortLinks(body.links ?? [])
  return links.map(link => ({ ...link, shortUrl: shortLinkUrl(link), subjectUrl: body.subject ? shortLinkUrl(link, body.subject) : null }))
})
