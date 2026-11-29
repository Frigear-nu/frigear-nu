// Test only: answers the server's fetches of `https://cimd.example.test/*`, the host of the test's Client ID Metadata
// Documents (it is on the fixture's `dynamicClients.allowedHosts`). Production code fetches as usual; only this fixture
// puts something in front of the global `fetch`. `GET /api/test/cimd-fetches` counts what reached it.
const HOST = 'https://cimd.example.test'

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), {
  status: 200,
  ...init,
  headers: { 'content-type': 'application/json', 'cache-control': 'max-age=600', ...init.headers },
})

const documents: Record<string, () => Response> = {
  // A CLI on this computer: only loopback redirects, registered without a port (Claude Code does this).
  '/client.json': () => json({
    client_id: `${HOST}/client.json`,
    client_name: 'CIMD Test Client',
    client_uri: `${HOST}/`,
    redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
    // ChatGPT's document says `private_key_jwt`: the client is public anyway.
    token_endpoint_auth_method: 'private_key_jwt',
  }),
  '/web.json': () => json({
    client_id: `${HOST}/web.json`,
    client_name: 'CIMD Web Client',
    redirect_uris: [`${HOST}/callback`],
  }),
  '/mismatch.json': () => json({ client_id: `${HOST}/other.json`, redirect_uris: ['http://localhost/callback'] }),
  '/redirect.json': () => new Response(null, { status: 302, headers: { location: `${HOST}/client.json` } }),
  '/big.json': () => json({ client_id: `${HOST}/big.json`, redirect_uris: ['http://localhost/callback'], padding: 'x'.repeat(12 * 1024) }),
  '/html.json': () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
}

export default defineNitroPlugin(() => {
  const fetches: string[] = []
  ;(globalThis as Record<string, unknown>).__cimdFetches = fetches
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith(`${HOST}/`)) return original(input, init)
    fetches.push(url)
    const document = documents[new URL(url).pathname]
    return document ? document() : new Response('Not found', { status: 404 })
  }) as typeof fetch
})
