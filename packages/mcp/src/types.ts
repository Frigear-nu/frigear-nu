export interface McpOAuthOptions {
  /**
   * Whether a request to the MCP route without any credential (no bearer token, no cookie session) is answered with
   * `401` and a `WWW-Authenticate` challenge pointing at the Protected Resource Metadata, which is what starts the
   * sign-in in MCP clients (Claude, ChatGPT, VS Code, Cursor). `false` keeps anonymous requests going through (they
   * only see what an anonymous caller may see). A bearer token that is presented but refused is always answered with
   * `401 invalid_token`, so clients refresh or sign in again. Default `true`.
   */
  requireAuth?: boolean
  /**
   * The issuer of an external authorization server, announced in the Protected Resource Metadata. Not needed with
   * `@frigear-nu/oauth-server` installed (this site is the authorization server then); setting it turns OAuth on
   * without it. That server must issue tokens this site's auth resolvers accept.
   */
  authorizationServer?: string
  /**
   * The scopes clients are told to ask for (`scope` in the challenge, `scopes_supported` in the metadata). Default:
   * the permissions of the registered MCP tools, resources and prompts that a token may hold (not `sessionOnly`).
   */
  scopes?: string[]
}

export interface ModuleOptions {
  /** Route of the MCP endpoint. */
  route?: string
  /**
   * Sign-in for MCP clients (MCP authorization, OAuth 2.1): Protected Resource Metadata (RFC 9728) and a `401`
   * challenge on the MCP route. On by itself when `@frigear-nu/oauth-server` is installed (the route is registered as
   * its resource) or `authorizationServer` is set; `false` turns it off.
   */
  oauth?: false | McpOAuthOptions
}

/** What the runtime reads (`runtimeConfig.mcpModules.oauth`), decided once every module is set up. */
export interface McpOAuthRuntimeConfig {
  enabled: boolean
  route: string
  requireAuth: boolean
  /** An external issuer; empty when `@frigear-nu/oauth-server` on this site is the authorization server. */
  authorizationServer: string
  scopes: string[]
  /** Whether the toolkit serves custom handlers under `/mcp/:handler` (protected like the route itself). */
  handlers: boolean
  /** `resource_name` in the metadata: the toolkit's `mcp.name`, else the site name. */
  name: string
}

/** What the app side may read (`runtimeConfig.public.mcpModules`), for pages that tell users how to connect. */
export interface McpPublicRuntimeConfig {
  /** The MCP route, e.g. `/mcp`. */
  route: string
  /** Whether MCP clients sign in with OAuth there (no API token needed). */
  oauth: boolean
}

export type { ScopedAccess } from './runtime/utils/access'
export type { McpDefinitionKind } from './runtime/utils/build'
