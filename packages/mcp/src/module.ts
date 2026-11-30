import { addServerHandler, addServerImportsDir, addNitroPlugin, createResolver, defineNuxtModule, hasNuxtModule } from '@nuxt/kit'
import { inlineModuleRuntime } from '@frigear-nu/module-kit/utils'
import type { Nuxt } from '@nuxt/schema'
import type { McpOAuthRuntimeConfig, McpPublicRuntimeConfig, ModuleOptions } from './types'

export type { McpPublicRuntimeConfig, ModuleOptions } from './types'
export { addMcpDefinitions } from './runtime/utils/build'

declare module 'nuxt/schema' {
  interface NuxtConfig {
    mcpModules?: ModuleOptions
  }
  interface RuntimeConfig {
    mcpModules?: { oauth?: McpOAuthRuntimeConfig }
  }
  interface PublicRuntimeConfig {
    mcpModules?: McpPublicRuntimeConfig
  }
}

const OAUTH_SERVER = '@frigear-nu/oauth-server'
// The toolkit mounts custom handlers here, whatever its route.
const CUSTOM_HANDLER_ROUTE = '/mcp/:handler'

const DEFAULT_INSTRUCTIONS = [
  'You act as the signed-in user, limited to the scopes of the API token in use. You only see the tools that token and the user are allowed to use.',
  'Personal data of other people (names, emails, form answers) is withheld unless the token carries the matching "*:pii" scope. Responses say when something was withheld; report that to the user instead of looking for another way to get it.',
  'All monetary values, in tool inputs and outputs, are in whole currency units next to a currency code: 52.2 with "USD" means 52.20 US dollars, never cents. Currencies without decimals (JPY) are whole numbers.',
  'Some settings are deliberately not available here, for example where form submissions are delivered, because changing them could be used to exfiltrate data. When a tool refuses for that reason, tell the user to make the change in the admin UI.',
].join('\n')

export default defineNuxtModule<ModuleOptions>({
  // Not `mcp`: that key belongs to @nuxtjs/mcp-toolkit.
  meta: { name: '@frigear-nu/mcp', configKey: 'mcpModules' },
  defaults: {},
  moduleDependencies: {
    '@frigear-nu/auth': { version: '>=0.0.1' },
    '@nuxtjs/mcp-toolkit': {
      version: '>=0.24.0',
      defaults: {},
    },
  },
  setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)

    // `useEvent()` inside tool handlers is how the scoped definers reach the request.
    nuxt.options.nitro.experimental = { ...nuxt.options.nitro.experimental, asyncContext: true }

    // Standing instructions the client puts in the agent's context, so limits are explained up front.
    const host = nuxt.options as typeof nuxt.options & { mcp?: { route?: string, name?: string, instructions?: string } }
    host.mcp = {
      ...host.mcp,
      ...(options.route ? { route: options.route } : {}),
      instructions: host.mcp?.instructions ?? DEFAULT_INSTRUCTIONS,
    }

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/mcp'))

    // For pages that show how to connect (the account's API tokens page): where the endpoint is and whether clients
    // sign in there. `oauth` turns true at `modules:done` when it is on.
    nuxt.options.runtimeConfig.public.mcpModules = { route: normalizeRoute(host.mcp.route), oauth: false }

    setupOAuth(options, nuxt, resolver, host.mcp)
  },
})

type Resolver = ReturnType<typeof createResolver>

const normalizeRoute = (route: string | undefined) => (route ?? '/mcp').replace(/\/+$/, '') || '/mcp'

/**
 * MCP authorization: the route becomes an RFC 8707 resource of `@frigear-nu/oauth-server` (its tokens for it carry it
 * as `aud` and only work there), and, once every module is installed and OAuth turns out to be on, the Protected
 * Resource Metadata routes and the 401 challenge are added.
 */
function setupOAuth(options: ModuleOptions, nuxt: Nuxt, resolver: Resolver, mcp: { route?: string, name?: string }) {
  if (options.oauth === false) return
  const oauth = options.oauth ?? {}
  const route = normalizeRoute(mcp.route)

  // `addOAuthResource` from `@frigear-nu/oauth-server/utils`, without depending on that package (it depends on this
  // one): the hook only runs when it is installed.
  const hook = nuxt.hook as unknown as (name: 'oauth-server:resources', fn: (list: string[]) => void) => void
  hook('oauth-server:resources', (list) => {
    list.push(route)
  })

  nuxt.hook('modules:done', () => {
    const authorizationServer = oauth.authorizationServer?.trim() ?? ''
    if (!hasNuxtModule(OAUTH_SERVER, nuxt) && !authorizationServer) return

    const site = (nuxt.options as typeof nuxt.options & { site?: { name?: string } }).site
    nuxt.options.runtimeConfig.mcpModules = {
      ...nuxt.options.runtimeConfig.mcpModules,
      oauth: {
        enabled: true,
        route,
        requireAuth: oauth.requireAuth !== false,
        authorizationServer,
        scopes: oauth.scopes ?? [],
        handlers: false,
        name: mcp.name || site?.name || '',
      },
    }
    nuxt.options.runtimeConfig.public.mcpModules = { route, oauth: true }

    // Method routes: on the same path they win over the toolkit's any-method 404 handlers, whatever the module order.
    const metadata = resolver.resolve('./runtime/server/routes/protected-resource')
    for (const path of ['/.well-known/oauth-protected-resource', `/.well-known/oauth-protected-resource${route}`, `${route}/.well-known/oauth-protected-resource`]) {
      for (const method of ['get', 'head', 'options'] as const) addServerHandler({ route: path, method, handler: metadata })
    }
    const authorizationServerMetadata = resolver.resolve('./runtime/server/routes/authorization-server')
    for (const name of ['oauth-authorization-server', 'openid-configuration']) {
      for (const method of ['get', 'head'] as const) addServerHandler({ route: `${route}/.well-known/${name}`, method, handler: authorizationServerMetadata })
    }
    // After `@frigear-nu/auth`'s middleware (registered in its setup), so the bearer is resolved already.
    addServerHandler({ middleware: true, handler: resolver.resolve('./runtime/server/middleware/oauth-challenge') })
  })

  // The toolkit adds its custom handler route at `modules:done` only when there are custom handlers: protect those too.
  nuxt.hook('nitro:config', (config) => {
    const runtime = (config.runtimeConfig as { mcpModules?: { oauth?: McpOAuthRuntimeConfig } } | undefined)?.mcpModules?.oauth
    if (runtime?.enabled) runtime.handlers = (config.handlers ?? []).some(handler => handler?.route === CUSTOM_HANDLER_ROUTE && !handler.middleware)
  })
}
