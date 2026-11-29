// Only added when `@frigear-nu/short-links` is installed (and `inbox.shortLinks` is not `false`): a reply sent with
// `shortenLinks` gets the inbox's short link of each URL in it. One link per URL, owned by `inbox` without a record, so
// the same URL in another reply reuses it and its counter adds up; it never expires, so old replies keep working.
export default defineNitroPlugin(() => {
  setInboxLinkShortener(async (event, url, { authorId }) => {
    // Without `shortLinks.baseUrl` or a site URL there is no absolute short URL to send: keep the link as written.
    const prefix = shortLinkUrl({ code: '_' }, null, event).slice(0, -1)
    if (!/^https?:\/\//.test(prefix)) return url
    // A link that already is one of ours stays as it is.
    if (url.startsWith(prefix)) return url
    const link = await findOrCreateShortLink({ url, owner: { module: 'inbox' }, createdBy: authorId })
    return shortLinkUrl(link, null, event)
  })
})
