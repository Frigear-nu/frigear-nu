import {
  compileRoles,
  createPermissionRegistry,
  holds,
  holdsEveryUserPermission,
  isKnownPermission,
  validateNamedScopes,
} from './permissions'
import type {
  NamedScopes,
  PermissionDefinition,
  PermissionRegistry,
  RoleContribution,
  RoleTable,
  ScopeDefinition,
} from './permissions'

// The build-time compile step of access control, framework-free so it is unit tested on its own. `module.ts` collects
// the registrations (`addPermission`, `addRole`, ...) at `modules:done` and hands them here; any error fails the build.

/**
 * A role as registered with `addRole`: a module's definition, or the host's (`source: 'host'`, or the equivalent
 * `override: true`), which merges into the module definitions unless `replace: true`.
 */
export interface RoleRegistration extends RoleContribution {
  /** Same as `source: 'host'`. */
  override?: boolean
}

export interface CompileAccessInput {
  permissions: readonly PermissionDefinition[]
  roles?: readonly RoleRegistration[]
  defaultRoles?: readonly string[]
  requirementNames?: readonly string[]
  namedScopes?: readonly ScopeDefinition[]
  /** Permissions named by route rules (`routeRules[pattern].permission`), by pattern. */
  routePermissions?: Readonly<Record<string, string>>
}

export interface CompiledAccess {
  registry: PermissionRegistry
  roles: RoleTable
  namedScopes: NamedScopes
  /** Notes worth a warning (`grantTo` into a missing role), never errors. */
  warnings: string[]
  errors: string[]
}

const unique = <T>(values: Iterable<T>) => [...new Set(values)]

/**
 * Builds the permission registry, the role table and the named scopes from every registration, and reports every
 * configuration error at once (`module.ts` throws on them).
 */
export function compileAccess(input: CompileAccessInput): CompiledAccess {
  const warnings: string[] = []
  const { value: registry, errors } = createPermissionRegistry(input.permissions)
  const contributions: RoleContribution[] = (input.roles ?? []).map(({ override, ...role }) => ({
    ...role,
    source: override ? 'host' : (role.source ?? 'module'),
  }))

  const compiled = compileRoles({ contributions, defaultRoles: input.defaultRoles, registry, requirementNames: input.requirementNames })
  errors.push(...compiled.errors)
  warnings.push(...(compiled.warnings ?? []))
  warnings.push(...topRoleWarnings(compiled.value, registry))

  const namedScopes: Record<string, ScopeDefinition> = {}
  for (const scope of input.namedScopes ?? []) {
    if (Object.hasOwn(namedScopes, scope.name)) {
      const previous = namedScopes[scope.name]!
      namedScopes[scope.name] = { ...previous, ...scope, permissions: unique([...(previous.permissions ?? []), ...(scope.permissions ?? [])]) }
      continue
    }
    namedScopes[scope.name] = { ...scope }
  }
  for (const name of Object.keys(namedScopes)) {
    if (isKnownPermission(name, registry)) errors.push(`Scope "${name}" has the name of a registered permission.`)
  }
  errors.push(...validateNamedScopes(namedScopes, registry))

  for (const [pattern, permission] of Object.entries(input.routePermissions ?? {})) {
    if (!isKnownPermission(permission, registry)) errors.push(`Route rule "${pattern}" requires "${permission}", which is not a registered permission.`)
  }

  return { registry, roles: compiled.value, namedScopes, warnings, errors }
}

/**
 * Warns when roles grant `*` but none of them holds every permission a user can hold: `*` never covers a sensitive
 * permission, so a sensitive one a module adds and nobody grants by name takes the top role away from the admins. They
 * can then no longer give out their own role or give themselves a membership. Silent when no role grants `*`.
 */
export function topRoleWarnings(table: RoleTable, registry: PermissionRegistry): string[] {
  const wildcardRoles = Object.values(table.roles)
    .filter(role => [role.name, ...role.inherited].some(name => table.roles[name]?.grant.includes('*')))
  if (!wildcardRoles.length || wildcardRoles.some(role => holdsEveryUserPermission(role.permissions, registry))) return []
  return wildcardRoles.map((role) => {
    const missing = Object.values(registry.permissions)
      .filter(permission => !permission.device && !holds(role.permissions, permission.name, registry))
      .map(permission => `"${permission.name}"`)
    return `Role "${role.name}" grants "*" but not the sensitive permissions ${missing.join(', ')}: no role holds every permission, so nobody may give out the top role or a membership to themselves. Grant them by name.`
  })
}

/** The `permission` of every route rule that has one (keys `permission`, `authenticated`, `guest`). */
export function routeRulePermissions(routeRules: Readonly<Record<string, unknown>> | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [pattern, rule] of Object.entries(routeRules ?? {})) {
    const permission = rule && typeof rule === 'object' ? (rule as { permission?: unknown }).permission : undefined
    if (permission === undefined || permission === false) continue
    result[pattern] = typeof permission === 'string' ? permission : String(permission)
  }
  return result
}

/** Imports a shared policy file must not have: it is also bundled into the client and resource servers. */
export function sharedPolicyImportErrors(path: string, source: string): string[] {
  const forbidden = ['#imports', '@nuxthub/db', '#auth/', 'h3']
  return forbidden
    .filter(name => new RegExp(`(?:from|import)\\s*\\(?\\s*['"]${name.replace(/[/#]/g, '\\$&')}`).test(source))
    .map(name => `The shared policy file ${path} imports "${name}": shared policies must stay framework-free (import from @frigear-nu/auth/policies only).`)
}

/** The generated `types/auth-access.d.ts`: the registered permissions and roles as keys of global interfaces. */
export function accessTypes(names: { permissions: readonly string[], roles: readonly string[] }): string {
  const keys = (list: readonly string[]) => list.map(name => `    ${JSON.stringify(name)}: true`).join('\n')
  return [
    '// Generated by @frigear-nu/auth from the registered permissions and roles (`defineAccess`, `authorization.roles`).',
    'declare global {',
    '  interface FrigearPermissions {',
    keys(names.permissions),
    '  }',
    '  interface FrigearRoles {',
    keys(names.roles),
    '  }',
    '}',
    'export {}',
    '',
  ].filter(line => line !== '').join('\n') + '\n'
}
