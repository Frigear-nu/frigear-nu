import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isoCBOR } from '@simplewebauthn/server/helpers'

// A whole passkey ceremony (sign up, then sign in) through nuxt-auth-utils' handlers and the installed
// `@simplewebauthn/server`, with a software authenticator. The other passkey tests stub both, so this is the one that
// notices a major of `@simplewebauthn/server` that no longer fits.
const authUtils = realpathSync(fileURLToPath(new URL('../../node_modules/nuxt-auth-utils', import.meta.url)))
// Only the runtime config needs a Nuxt build. Mocked by the path nuxt-auth-utils resolves: pnpm can give it another
// copy of `nuxt` than this package, and a mock of `nuxt/server` would then not reach it.
vi.doMock(createRequire(`${authUtils}/package.json`).resolve('nuxt/server'), async importOriginal => ({
  ...await importOriginal<object>(),
  useRuntimeConfig: () => ({ webauthn: { register: {}, authenticate: {} } }),
}))

// By path: nuxt-auth-utils only exposes its handlers as Nitro auto-imports.
const { defineWebAuthnRegisterEventHandler } = await import(`${authUtils}/dist/runtime/server/lib/webauthn/register.js`)
const { defineWebAuthnAuthenticateEventHandler } = await import(`${authUtils}/dist/runtime/server/lib/webauthn/authenticate.js`)

const ORIGIN = 'https://app.example.org'
type Answer = { attemptId: string, creationOptions: { challenge: string, pubKeyCredParams: unknown[] }, requestOptions: { challenge: string }, verified?: boolean }
type StoredCredential = { id: string, publicKey: string, counter: number, transports?: string[] }

const challenges = new Map<string, string>()
const credentials = new Map<string, StoredCredential>()
const challengeStore = {
  storeChallenge: async (_event: unknown, challenge: string, attemptId: string) => { challenges.set(attemptId, challenge) },
  getChallenge: async (_event: unknown, attemptId: string) => challenges.get(attemptId) ?? '',
}

const register = defineWebAuthnRegisterEventHandler({
  ...challengeStore,
  onSuccess: async (_event: unknown, { credential }: { credential: StoredCredential }) => { credentials.set(credential.id, credential) },
})
const authenticate = defineWebAuthnAuthenticateEventHandler({
  ...challengeStore,
  getCredential: async (_event: unknown, id: string) => credentials.get(id),
  onSuccess: async (_event: unknown, { credential, authenticationInfo }: { credential: StoredCredential, authenticationInfo: { newCounter: number } }) => {
    credentials.set(credential.id, { ...credential, counter: authenticationInfo.newCounter })
  },
})

/** Runs a handler on a JSON request, as the server would. */
const post = (handler: (event: { req: Request }) => Promise<Answer>, body: unknown) =>
  handler({ req: new Request(ORIGIN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })

const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest()

/** An ES256 authenticator without attestation, as platform passkeys answer by default. */
function createAuthenticator() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' })
  const id = randomBytes(16)
  let counter = 0

  // rpIdHash, flags (user present, user verified, and attested data when given), signature counter.
  const authenticatorData = (attested?: Uint8Array) => {
    const count = Buffer.alloc(4)
    count.writeUInt32BE(++counter)
    return Buffer.concat([sha256(new URL(ORIGIN).hostname), Buffer.from([attested ? 0x45 : 0x05]), count, attested ?? Buffer.alloc(0)])
  }
  const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }))
  const respond = (response: Record<string, string>) => ({ id: id.toString('base64url'), rawId: id.toString('base64url'), type: 'public-key', clientExtensionResults: {}, response })

  return {
    register(challenge: string) {
      const coseKey = isoCBOR.encode(new Map<number, number | Uint8Array>([
        [1, 2], [3, -7], [-1, 1],
        [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))],
        [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
      ]))
      const idLength = Buffer.alloc(2)
      idLength.writeUInt16BE(id.length)
      const authData = authenticatorData(Buffer.concat([Buffer.alloc(16), idLength, id, coseKey]))
      const attestationObject = isoCBOR.encode(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(authData)]]) as never)
      return respond({
        clientDataJSON: clientData('webauthn.create', challenge).toString('base64url'),
        attestationObject: Buffer.from(attestationObject).toString('base64url'),
      })
    },
    authenticate(challenge: string) {
      const authData = authenticatorData()
      const clientDataJSON = clientData('webauthn.get', challenge)
      return respond({
        clientDataJSON: clientDataJSON.toString('base64url'),
        authenticatorData: authData.toString('base64url'),
        signature: sign('sha256', Buffer.concat([authData, sha256(clientDataJSON)]), privateKey).toString('base64url'),
      })
    },
  }
}

const user = { userName: 'ada@example.org' }

async function signUp(authenticator: ReturnType<typeof createAuthenticator>) {
  const { creationOptions, attemptId } = await post(register, { user, verify: false })
  return post(register, { user, verify: true, attemptId, response: authenticator.register(creationOptions.challenge) })
}

describe('a passkey ceremony with the installed @simplewebauthn/server', () => {
  beforeEach(() => {
    challenges.clear()
    credentials.clear()
  })

  it('offers ES256 and registers a passkey', async () => {
    const { creationOptions } = await post(register, { user, verify: false })
    expect(creationOptions.pubKeyCredParams).toContainEqual({ alg: -7, type: 'public-key' })

    expect(await signUp(createAuthenticator())).toMatchObject({ verified: true })
    expect([...credentials.values()]).toMatchObject([{ counter: 1, publicKey: expect.any(String) }])
  })

  it('signs in with the stored passkey and moves its counter', async () => {
    const authenticator = createAuthenticator()
    await signUp(authenticator)

    const { requestOptions, attemptId } = await post(authenticate, { verify: false })
    expect(await post(authenticate, { verify: true, attemptId, response: authenticator.authenticate(requestOptions.challenge) })).toMatchObject({ verified: true })
    expect([...credentials.values()]).toMatchObject([{ counter: 2 }])
  })

  it('refuses an answer to another challenge', async () => {
    const authenticator = createAuthenticator()
    await signUp(authenticator)

    const { attemptId } = await post(authenticate, { verify: false })
    const response = authenticator.authenticate(randomBytes(32).toString('base64url'))
    await expect(post(authenticate, { verify: true, attemptId, response })).rejects.toThrow('challenge')
    expect([...credentials.values()]).toMatchObject([{ counter: 1 }])
  })
})
