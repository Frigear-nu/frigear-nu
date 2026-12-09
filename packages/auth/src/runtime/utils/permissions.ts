/**
 * The access-control vocabulary and its pure decision core.
 *
 * - A **permission** is a `resource:action` string, registered by modules or the host. It is the only thing code checks.
 * - A **role** is a named bundle of permissions (`grant`), other roles (`inherit`), `requirements` and `auto`.
 * - A **scope** is what a delegated credential may do: a permission, a wildcard, or a named scope that expands to
 *   permissions (`tickets` -> `tickets:read`, `tickets:write`) or to nothing (`openid`).
 * - A **policy** refines one permission against a record. It can deny, never grant.
 *
 * Everything here is framework-free (no Nuxt, Vue or h3), so the same rules run at build time, on the server, in the
 * client and on resource servers. The server wrapper (`authorize`, `inspect`, ...) resolves the inputs (the hook, the
 * roles, the policies) and hands them to `decide`.
 */

import type { Permission } from './access'

// ---------------------------------------------------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------------------------------------------------

/** Every permission, held by `*`. Never covers a sensitive permission. */
export const ANY_PERMISSION = '*'

/** Suffix of permissions that expose other people's personal data: sensitive by default. */
const PII_SUFFIX = ':pii'

const SEGMENT = '[a-z0-9][a-z0-9._-]*'
const PERMISSION_PATTERN = new RegExp(`^${SEGMENT}:${SEGMENT}$`)
const NAMED_SCOPE_PATTERN = new RegExp(`^${SEGMENT}$`)

export interface PermissionDefinition {
  /** `resource:action`, lower case (`events:update`, `member-area:view`). */
  name: string
  label?: string
  labelKey?: string
  description?: string
  descriptionKey?: string
  /** Groups permissions in admin views; defaults to the resource. */
  group?: string
  /** Never covered by a wildcard (`*`, `resource:*`): only held when granted by name. Defaults to `true` for `:pii`. */
  sensitive?: boolean
  /** Only a cookie session may use it: never held by an API token or an OAuth token, never offered as a scope. */
  sessionOnly?: boolean
  /**
   * Only a device (a user-less `device` principal, from a resolver registered with `addAuthResolver`) may hold it, and
   * only when its credential lists it. Never granted to a role (`grant`, `grantTo`), never `implicit` or `sessionOnly`,
   * never offered as a scope, never covered by a wildcard (it is `sensitive`). A user never holds it, whatever the
   * `authorization:before` hook says.
   */
  device?: boolean
  /** Held by every signed-in user, also without `@frigear-nu/authorization` (self-service: `tickets:read`). */
  implicit?: boolean
  /** Old names that, when held, also hold this permission. Expanded on the held side only. */
  aliases?: string[]
  /**
   * Roles a module grants this permission to by default (by name; roles inheriting them get it too). A role that is
   * not configured is skipped (a build note), as is a host role defined with `replace: true`.
   */
  grantTo?: string[]
  /** The module that registered it (`registerAccess` sets the resource), shown on the roles admin pages. None for the host's. */
  from?: string
}

/** A registered permission with its defaults applied. */
export interface ResolvedPermission {
  name: string
  resource: string
  label?: string
  labelKey?: string
  description?: string
  descriptionKey?: string
  group: string
  sensitive: boolean
  sessionOnly: boolean
  /** Device-only (`PermissionDefinition.device`). */
  device: boolean
  implicit: boolean
  aliases: string[]
  /** Roles it is granted to by default (`grantTo`), unioned over every registration. */
  grantTo: string[]
  /** The module that registered it; none for a permission only the host registered. */
  from?: string
}

export interface PermissionRegistry {
  /** Registered permissions by name. */
  permissions: Record<string, ResolvedPermission>
  /** Alias -> the permissions it expands to (an old name may split into several). */
  aliases: Record<string, string[]>
}

export interface BuildResult<T> {
  value: T
  /** Human-readable build errors. A module throws when there are any. */
  errors: string[]
  /** Notes that are no error (a `grantTo` naming a role that is not configured). */
  warnings?: string[]
}

/** An own entry of a lookup table, so runtime strings like `constructor` never resolve to `Object.prototype` members. */
function own<T>(table: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return table && Object.hasOwn(table, key) ? table[key] : undefined
}

/** The resource part of `resource:action`. */
export function permissionResource(permission: string): string {
  const separator = permission.indexOf(':')
  return separator > 0 ? permission.slice(0, separator) : permission
}

export function isWildcard(value: string): boolean {
  return value === ANY_PERMISSION || value.endsWith(':*')
}

/** `null` when `name` is a valid `resource:action` permission name, otherwise why not. */
export function validatePermissionName(name: string): string | null {
  if (typeof name !== 'string' || !name) return 'a permission name must be a non-empty string'
  if (name.includes('*')) return `"${name}" is a wildcard, not a permission name`
  if (!PERMISSION_PATTERN.test(name)) return `"${name}" is not a \`resource:action\` permission name (lower case, one colon)`
  return null
}

/** `null` when `grant` is a valid role grant or permission scope (`*`, `resource:*` or a permission name). */
export function validateGrant(grant: string): string | null {
  if (grant === ANY_PERMISSION) return null
  if (grant.endsWith(':*')) {
    return NAMED_SCOPE_PATTERN.test(grant.slice(0, -2)) ? null : `"${grant}" is not a valid \`resource:*\` wildcard`
  }
  return validatePermissionName(grant)
}

/** Applies the defaults of a definition (`sensitive` for `:pii`, `group` from the resource). */
export function resolvePermission(definition: PermissionDefinition): ResolvedPermission {
  const resource = permissionResource(definition.name)
  return {
    name: definition.name,
    resource,
    label: definition.label,
    labelKey: definition.labelKey,
    description: definition.description,
    descriptionKey: definition.descriptionKey,
    group: definition.group ?? resource,
    // A device permission is never covered by a wildcard.
    sensitive: definition.sensitive ?? (definition.device === true || definition.name.endsWith(PII_SUFFIX)),
    sessionOnly: definition.sessionOnly ?? false,
    device: definition.device ?? false,
    implicit: definition.implicit ?? false,
    aliases: [...new Set(definition.aliases ?? [])],
    grantTo: [...new Set(definition.grantTo ?? [])],
    ...(definition.from && { from: definition.from }),
  }
}

const CONFLICT_KEYS = ['sensitive', 'sessionOnly', 'device', 'implicit'] as const

/**
 * Merges permission definitions into a registry. The same name may be registered twice (a module and the host) as long
 * as the security-relevant fields agree; labels of a later definition win.
 */
export function createPermissionRegistry(definitions: readonly PermissionDefinition[]): BuildResult<PermissionRegistry> {
  const errors: string[] = []
  const permissions: Record<string, ResolvedPermission> = {}
  for (const definition of definitions) {
    const invalid = validatePermissionName(definition.name)
    if (invalid) {
      errors.push(`Invalid permission: ${invalid}.`)
      continue
    }
    const next = resolvePermission(definition)
    const deviceError = deviceDefinitionError(next)
    if (deviceError) {
      errors.push(deviceError)
      continue
    }
    const previous = own(permissions, next.name)
    if (previous) {
      const conflict = CONFLICT_KEYS.find(key => previous[key] !== next[key])
      if (conflict) {
        errors.push(`Permission "${next.name}" is registered twice with a different \`${conflict}\`.`)
        continue
      }
      permissions[next.name] = {
        ...previous,
        ...Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)),
        // The resource is only a default group: keep an explicit group unless this definition names one.
        group: definition.group ?? previous.group,
        // The first module to register a permission owns it: a later registration (the host's) does not move it.
        ...((previous.from ?? next.from) && { from: previous.from ?? next.from }),
        aliases: [...new Set([...previous.aliases, ...next.aliases])],
        grantTo: [...new Set([...previous.grantTo, ...next.grantTo])],
      } as ResolvedPermission
      continue
    }
    permissions[next.name] = next
  }

  const aliases: Record<string, string[]> = {}
  for (const permission of Object.values(permissions)) {
    for (const alias of permission.aliases) {
      const invalid = validatePermissionName(alias)
      if (invalid) errors.push(`Invalid alias of "${permission.name}": ${invalid}.`)
      else if (own(permissions, alias)) errors.push(`Alias "${alias}" of "${permission.name}" is itself a registered permission.`)
      else (aliases[alias] ??= []).push(permission.name)
    }
  }
  for (const targets of Object.values(aliases)) targets.sort()
  return { value: { permissions, aliases }, errors }
}

/** Why a device permission's definition is invalid, or `null`: a device permission belongs to devices only. */
function deviceDefinitionError(permission: ResolvedPermission): string | null {
  if (!permission.device) return null
  if (permission.sessionOnly) return `Permission "${permission.name}" cannot be both \`device\` and \`sessionOnly\`.`
  if (permission.implicit) return `Permission "${permission.name}" is \`device\` and cannot be \`implicit\`.`
  if (!permission.sensitive) return `Permission "${permission.name}" is \`device\` and cannot be \`sensitive: false\` (no wildcard may cover it).`
  if (permission.grantTo.length) return `Permission "${permission.name}" is \`device\` and cannot be granted to roles (\`grantTo\`).`
  if (permission.aliases.length) return `Permission "${permission.name}" is \`device\` and cannot have aliases.`
  return null
}

export function isKnownPermission(name: string, registry: PermissionRegistry): boolean {
  return Object.hasOwn(registry.permissions, name)
}

/** The permissions every signed-in user holds (`implicit`). */
export function implicitPermissions(registry: PermissionRegistry): string[] {
  return Object.values(registry.permissions).filter(p => p.implicit).map(p => p.name).sort()
}

/**
 * Whether one held grant covers `permission`: by name, or by a wildcard (`*`, `resource:*`) unless the permission is
 * sensitive. Without a definition, `:pii` permissions count as sensitive. Aliases are not considered here (`holds`).
 */
export function matches(held: string, permission: string, definition?: Pick<ResolvedPermission, 'sensitive'>): boolean {
  if (held === permission) return true
  const sensitive = definition?.sensitive ?? permission.endsWith(PII_SUFFIX)
  if (sensitive) return false
  if (held === ANY_PERMISSION) return true
  return held === `${permissionResource(permission)}:*` && permission.includes(':')
}

/**
 * Whether a held list (role grants, a token's frozen permissions) covers a registered `permission`. Unknown
 * permissions are never held (fail closed). Aliases expand on the held side only: holding the old name `events:manage`
 * holds what it was split into, while checking for `events:manage` (no longer registered) fails.
 */
export function holds(held: readonly string[], permission: string, registry: PermissionRegistry): boolean {
  const definition = own(registry.permissions, permission)
  if (!definition) return false
  for (const grant of held) {
    if (matches(grant, permission, definition)) return true
    if (own(registry.aliases, grant)?.includes(permission)) return true
  }
  return false
}

/** Every registered permission a held list covers (concrete names, sorted). */
export function expandHeld(held: readonly string[], registry: PermissionRegistry): string[] {
  return Object.keys(registry.permissions).filter(name => holds(held, name, registry)).sort()
}

/**
 * Whether a held list covers every permission a user can hold: every registered permission except `device` ones (no
 * user ever holds those), sensitive ones by name. This is the top role (an admin granted `*` plus every sensitive
 * permission), the one who may manage their own role and give themselves a membership.
 */
export function holdsEveryUserPermission(held: readonly string[], registry: PermissionRegistry): boolean {
  return Object.values(registry.permissions).every(permission => permission.device || holds(held, permission.name, registry))
}

// ---------------------------------------------------------------------------------------------------------------------
// Scopes
// ---------------------------------------------------------------------------------------------------------------------

/** A named scope: a group of permissions under one name (`tickets`), or none (`openid`). */
export interface ScopeDefinition {
  name: string
  label?: string
  labelKey?: string
  description?: string
  descriptionKey?: string
  icon?: string
  /** The service (module) the scope belongs to, for grouping on consent and token screens. */
  service?: string
  /** The module that registered it (`registerAccess` sets the resource). None for the host's. */
  from?: string
  /** Permission names or wildcards. Never sensitive or `sessionOnly` permissions. */
  permissions?: string[]
  /** Bumped when `permissions` grows, so users are asked to consent again. */
  version?: number
}

export type NamedScopes = Readonly<Record<string, ScopeDefinition>>

/** Splits an OAuth `scope` string into unique, non-empty scopes. */
export function parseScopeString(scope: string | undefined | null): string[] {
  return [...new Set((scope ?? '').split(/\s+/).filter(Boolean))]
}

/** The permissions a delegated credential may ever hold: registered, neither `sessionOnly` nor `device`. */
function delegable(registry: PermissionRegistry): ResolvedPermission[] {
  return Object.values(registry.permissions).filter(p => !p.sessionOnly && !p.device)
}

/** Whether `scope` names something: a named scope, a permission (or alias) a token may hold, or a wildcard covering one. */
export function isKnownScope(scope: string, registry: PermissionRegistry, namedScopes: NamedScopes = {}): boolean {
  if (Object.hasOwn(namedScopes, scope)) return true
  const targets = own(registry.aliases, scope)
  if (targets) return targets.some(name => !registry.permissions[name]!.sessionOnly && !registry.permissions[name]!.device)
  if (isWildcard(scope)) return validateGrant(scope) === null && delegable(registry).some(p => matches(scope, p.name, p))
  const definition = own(registry.permissions, scope)
  return !!definition && !definition.sessionOnly && !definition.device
}

/**
 * The concrete permissions a set of scopes stands for, sorted. Named scopes expand to their permissions, aliases to
 * their targets, wildcards to every non-sensitive permission they cover. `sessionOnly` permissions and unknown scopes
 * expand to nothing. This is what a token's `permissions` claim freezes (intersected with its user's permissions).
 */
export function expandScopes(scopes: readonly string[], registry: PermissionRegistry, namedScopes: NamedScopes = {}): string[] {
  const held: string[] = []
  for (const scope of scopes) {
    const named = own(namedScopes, scope)
    if (named) held.push(...(named.permissions ?? []))
    else held.push(scope)
  }
  return delegable(registry).map(p => p.name).filter(name => holds(held, name, registry)).sort()
}

/** Build errors of named scopes: invalid names, unknown, sensitive or `sessionOnly` permissions. */
export function validateNamedScopes(namedScopes: NamedScopes, registry: PermissionRegistry): string[] {
  const errors: string[] = []
  for (const [key, scope] of Object.entries(namedScopes)) {
    if (scope.name !== key) errors.push(`Scope "${key}" is registered under a different name ("${scope.name}").`)
    if (!NAMED_SCOPE_PATTERN.test(key)) errors.push(`Scope "${key}" must be a single lower-case word without a colon.`)
    for (const permission of scope.permissions ?? []) {
      const invalid = validateGrant(permission)
      if (invalid) {
        errors.push(`Scope "${key}": ${invalid}.`)
        continue
      }
      // An alias stands for its targets, so it is checked like them.
      const definitions = (own(registry.aliases, permission) ?? [permission]).map(name => own(registry.permissions, name))
      if (definitions.some(definition => definition?.sensitive)) errors.push(`Scope "${key}" may not contain the sensitive permission "${permission}".`)
      else if (definitions.some(definition => definition?.sessionOnly)) errors.push(`Scope "${key}" may not contain the session-only permission "${permission}".`)
      else if (definitions.some(definition => definition?.device)) errors.push(`Scope "${key}" may not contain the device permission "${permission}".`)
      else if (!expandScopes([permission], registry).length) {
        errors.push(`Scope "${key}" grants "${permission}", which matches no permission a token may hold.`)
      }
    }
  }
  return errors
}

// ---------------------------------------------------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------------------------------------------------

export interface RoleDefinition {
  label?: string
  labelKey?: string
  description?: string
  descriptionKey?: string
  /** Permission names or wildcards. `*` never covers sensitive permissions: grant those by name. */
  grant?: string[]
  /** Roles whose permissions this role also holds. */
  inherit?: string[]
  /** Requirement name -> value; the role only counts while every requirement holds (`{ subscription: '*' }`). */
  requirements?: Record<string, unknown>
  /** Held by everyone who meets the requirements; never assigned, never in `defaultRoles`. */
  auto?: boolean
  /** Whether admins may assign it. Defaults to `true`, and is always `false` for `auto` and default roles. */
  assignable?: boolean
}

export interface CompiledRole {
  name: string
  label: string
  labelKey?: string
  description?: string
  descriptionKey?: string
  /** The role's own grants: host and module definitions, plus permissions granted to it (`grantTo`). */
  grant: string[]
  /** Direct parents. */
  inherit: string[]
  /** Every role this one inherits, transitively, without itself (sorted). */
  inherited: string[]
  /** Every registered permission the role and the roles it inherits hold, ignoring requirements (sorted). */
  permissions: string[]
  requirements: Record<string, unknown>
  auto: boolean
  /** A default role (`defaultRoles`): every signed-in user holds it. */
  default: boolean
  assignable: boolean
  /** Where each of `permissions` comes from: one entry per source (a role may get a permission several ways). */
  provenance: Record<string, RoleGrantOrigin[]>
  /** The module that defines the role (its first module definition); none when only the host defines it or replaces it. */
  from?: string
}

/** How a role came to hold a permission. */
export type RoleGrantVia = 'host' | 'module' | 'grantTo' | 'inherit'

export interface RoleGrantOrigin {
  via: RoleGrantVia
  /** The module (`module`, and `grantTo` when known) or the inherited role (`inherit`). */
  from?: string
}

/**
 * One definition of a role: from the host (`authorization.roles`) or a module (`addRole`). Module definitions of one
 * name are merged (grants and parents unioned, the first label wins, differing requirements or `auto` fail the build).
 * A host definition merges into them (its label, description, requirements, `auto` and `assignable` win; grants and
 * parents are unioned), unless `replace: true`, which drops the module definitions and the `grantTo` grants.
 */
export interface RoleContribution extends RoleDefinition {
  name: string
  /** Defaults to `module`. */
  source?: 'host' | 'module'
  /** The contributing module's name, shown as provenance. */
  from?: string
  /** Host only: replace the module definitions instead of merging into them. */
  replace?: boolean
}

export interface RoleTable {
  roles: Record<string, CompiledRole>
  defaultRoles: string[]
  /** Roles held by everyone meeting their requirements. */
  autoRoles: string[]
}

export interface CompileRolesInput {
  /** Roles as the host defines them (each one a host contribution). */
  roles?: Readonly<Record<string, RoleDefinition>>
  /** Host and module definitions to merge (`RoleContribution`). */
  contributions?: readonly RoleContribution[]
  defaultRoles?: readonly string[]
  registry: PermissionRegistry
  /** Names of the registered role requirements (`addRoleRequirement`). */
  requirementNames?: readonly string[]
}

interface MergedRoles {
  roles: Record<string, RoleDefinition>
  /** The module behind each role: the first module definition's `from` (none for host-only or replaced roles). */
  from: Record<string, string | undefined>
  /** Each role's own grants with where they came from. */
  origins: Record<string, Array<{ grant: string } & RoleGrantOrigin>>
  /** Roles a host defined with `replace: true`. */
  replaced: Set<string>
  errors: string[]
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Merges host and module role definitions (see `RoleContribution`). */
export function mergeRoleContributions(contributions: readonly RoleContribution[]): MergedRoles {
  const errors: string[] = []
  const byName = new Map<string, RoleContribution[]>()
  for (const contribution of contributions) {
    if (!contribution?.name) {
      errors.push('A role was defined without a name.')
      continue
    }
    const list = byName.get(contribution.name) ?? []
    list.push(contribution)
    byName.set(contribution.name, list)
  }
  const roles: Record<string, RoleDefinition> = {}
  const from: MergedRoles['from'] = {}
  const origins: MergedRoles['origins'] = {}
  const replaced = new Set<string>()
  for (const [name, list] of byName) {
    const hosts = list.filter(c => c.source === 'host')
    const replacing = hosts.some(c => c.replace)
    const modules = replacing ? [] : list.filter(c => c.source !== 'host')
    if (replacing) replaced.add(name)
    const merged: RoleDefinition = { grant: [], inherit: [] }
    const own: Array<{ grant: string } & RoleGrantOrigin> = []
    let requirementsFrom: string | undefined
    let autoFrom: string | undefined
    for (const module of modules) {
      merged.label ??= module.label
      merged.labelKey ??= module.labelKey
      merged.description ??= module.description
      merged.descriptionKey ??= module.descriptionKey
      merged.assignable ??= module.assignable
      if (module.requirements !== undefined) {
        if (merged.requirements !== undefined && !sameValue(merged.requirements, module.requirements)) {
          errors.push(`Role "${name}" has different requirements from ${requirementsFrom ?? 'a module'} and ${module.from ?? 'another module'}.`)
        }
        else {
          merged.requirements = module.requirements
          requirementsFrom = module.from
        }
      }
      if (module.auto !== undefined) {
        if (merged.auto !== undefined && merged.auto !== module.auto) errors.push(`Role "${name}" is \`auto\` in ${autoFrom ?? 'a module'} but not in ${module.from ?? 'another module'}.`)
        else {
          merged.auto = module.auto
          autoFrom = module.from
        }
      }
      merged.inherit!.push(...(module.inherit ?? []))
      for (const grant of module.grant ?? []) own.push({ grant, via: 'module', ...(module.from && { from: module.from }) })
    }
    for (const host of hosts) {
      for (const key of ['label', 'labelKey', 'description', 'descriptionKey', 'assignable', 'requirements', 'auto'] as const) {
        if (host[key] !== undefined) (merged as Record<string, unknown>)[key] = host[key]
      }
      merged.inherit!.push(...(host.inherit ?? []))
      for (const grant of host.grant ?? []) own.push({ grant, via: 'host' })
    }
    merged.inherit = [...new Set(merged.inherit)]
    merged.grant = [...new Set(own.map(entry => entry.grant))]
    roles[name] = merged
    from[name] = modules.find(module => module.from)?.from
    origins[name] = own
  }
  return { roles, from, origins, replaced, errors }
}

/** Builds the role table and reports every configuration error at once. */
export function compileRoles(input: CompileRolesInput): BuildResult<RoleTable> {
  const { registry } = input
  const merged = mergeRoleContributions([
    ...(input.contributions ?? []),
    ...Object.entries(input.roles ?? {}).map(([name, role]) => ({ ...role, name, source: 'host' as const })),
  ])
  const errors: string[] = [...merged.errors]
  const warnings: string[] = []
  const roles = merged.roles
  // Default grants of permissions (`grantTo`), into roles that exist and were not replaced by the host.
  for (const permission of Object.values(registry.permissions)) {
    for (const role of permission.grantTo ?? []) {
      if (!Object.hasOwn(roles, role)) {
        warnings.push(`Permission "${permission.name}" is granted to the role "${role}", which is not configured: skipped.`)
        continue
      }
      if (merged.replaced.has(role)) continue
      merged.origins[role]!.push({ grant: permission.name, via: 'grantTo', ...(permission.from && { from: permission.from }) })
      if (!roles[role]!.grant!.includes(permission.name)) roles[role]!.grant!.push(permission.name)
    }
  }
  const requirementNames = new Set(input.requirementNames ?? [])
  const defaultRoles = [...new Set(input.defaultRoles ?? [])]
  const names = Object.keys(roles)

  for (const name of defaultRoles) {
    if (!Object.hasOwn(roles, name)) errors.push(`Default role "${name}" is not defined.`)
    else if (roles[name]!.auto) errors.push(`Role "${name}" is \`auto\` and cannot be a default role.`)
  }

  for (const name of names) {
    const role = roles[name]!
    if (!NAMED_SCOPE_PATTERN.test(name)) errors.push(`Role name "${name}" must be lower case without a colon.`)
    for (const grant of role.grant ?? []) {
      const invalid = validateGrant(grant)
      if (invalid) errors.push(`Role "${name}": ${invalid}.`)
      else if (isWildcard(grant) ? !expandHeld([grant], registry).length : !isKnownPermission(grant, registry) && !own(registry.aliases, grant)) {
        errors.push(`Role "${name}" grants "${grant}", which ${isWildcard(grant) ? 'matches no' : 'is not a'} registered permission.`)
      }
      else if (own(registry.permissions, grant)?.device) errors.push(`Role "${name}" grants "${grant}", a device permission: only devices hold it.`)
    }
    for (const parent of role.inherit ?? []) {
      if (!Object.hasOwn(roles, parent)) errors.push(`Role "${name}" inherits "${parent}", which is not defined.`)
    }
    for (const requirement of Object.keys(role.requirements ?? {})) {
      if (!requirementNames.has(requirement)) errors.push(`Role "${name}" has the unknown requirement "${requirement}".`)
    }
    // An `auto` role is held by everyone meeting its requirements: without any, it would be held by everyone.
    if (role.auto && !Object.keys(role.requirements ?? {}).length) {
      errors.push(`Role "${name}" is \`auto\` but has no requirements: list them, or make it a default role.`)
    }
  }

  // Inheritance closure, reporting each cycle once.
  const closures: Record<string, string[]> = {}
  const reportedCycles = new Set<string>()
  const visit = (name: string, path: string[]): Set<string> => {
    const result = new Set<string>()
    for (const parent of roles[name]?.inherit ?? []) {
      if (!Object.hasOwn(roles, parent)) continue
      if (parent === path[0] || path.includes(parent)) {
        const cycle = [...path.slice(path.indexOf(parent)), parent]
        const key = [...new Set(cycle)].sort().join(',')
        if (!reportedCycles.has(key)) {
          reportedCycles.add(key)
          errors.push(`Roles inherit in a cycle: ${cycle.join(' -> ')}.`)
        }
        continue
      }
      result.add(parent)
      for (const ancestor of visit(parent, [...path, parent])) result.add(ancestor)
    }
    return result
  }
  for (const name of names) {
    const closure = visit(name, [name])
    closure.delete(name)
    closures[name] = [...closure].sort()
  }

  const compiledRoles: Record<string, CompiledRole> = {}
  for (const name of names) {
    const role = roles[name]!
    const isDefault = defaultRoles.includes(name)
    const auto = role.auto ?? false
    const grants = [name, ...closures[name]!].flatMap(member => roles[member]?.grant ?? [])
    compiledRoles[name] = {
      name,
      label: role.label ?? name,
      labelKey: role.labelKey,
      description: role.description,
      descriptionKey: role.descriptionKey,
      grant: [...(role.grant ?? [])],
      inherit: [...(role.inherit ?? [])],
      inherited: closures[name]!,
      permissions: expandHeld(grants, registry),
      requirements: { ...role.requirements },
      auto,
      default: isDefault,
      assignable: !auto && !isDefault && (role.assignable ?? true),
      provenance: {},
      ...(merged.from[name] && { from: merged.from[name] }),
    }
  }

  // Where each permission of a role comes from: its own grants (host, module, grantTo), then the roles it inherits.
  for (const name of names) {
    const compiled = compiledRoles[name]!
    for (const permission of compiled.permissions) {
      const list: RoleGrantOrigin[] = []
      const add = (origin: RoleGrantOrigin) => {
        if (!list.some(entry => entry.via === origin.via && entry.from === origin.from)) list.push(origin)
      }
      for (const { grant, ...origin } of merged.origins[name] ?? []) {
        if (holds([grant], permission, registry)) add(origin)
      }
      for (const parent of compiled.inherited) {
        if (holds(roles[parent]?.grant ?? [], permission, registry)) add({ via: 'inherit', from: parent })
      }
      compiled.provenance[permission] = list
    }
  }

  return {
    value: {
      roles: compiledRoles,
      defaultRoles: defaultRoles.filter(name => Object.hasOwn(compiledRoles, name)),
      autoRoles: names.filter(name => compiledRoles[name]!.auto),
    },
    errors,
    warnings,
  }
}

export interface EffectiveRolesInput {
  table: RoleTable
  /** Roles stored for the user (assigned or migrated). Unknown names are ignored and reported. */
  assigned: readonly string[]
  /** Roles added by the `authorization:roles` hook. */
  extra?: readonly string[]
  /** Whether every requirement of a role holds for the user. A requirement that threw counts as not met. */
  requirementsMet: (role: CompiledRole) => boolean
}

export interface EffectiveRoles {
  /** The roles the user holds, inheritance included (sorted). */
  roles: string[]
  /** Names that are not configured roles: kept in storage, ignored at runtime. */
  unknown: string[]
}

/**
 * The roles a user holds: assigned ∪ default ∪ auto ∪ hook roles, without the roles whose requirements fail, closed
 * over `inherit`. Requirements apply to inherited roles too, so inheriting a gated role never bypasses its gate.
 */
export function resolveEffectiveRoles(input: EffectiveRolesInput): EffectiveRoles {
  const { table } = input
  const unknown = new Set<string>()
  const queue = [...input.assigned, ...table.defaultRoles, ...table.autoRoles, ...(input.extra ?? [])]
  const held = new Set<string>()
  const checked = new Map<string, boolean>()
  while (queue.length) {
    const name = queue.shift()!
    if (held.has(name)) continue
    const role = own(table.roles, name)
    if (!role) {
      unknown.add(name)
      continue
    }
    if (!checked.has(name)) {
      let met: boolean
      try {
        met = Object.keys(role.requirements).length === 0 || input.requirementsMet(role)
      }
      catch {
        met = false
      }
      checked.set(name, met)
    }
    if (!checked.get(name)) continue
    held.add(name)
    queue.push(...role.inherit)
  }
  return { roles: [...held].sort(), unknown: [...unknown].sort() }
}

/** The held list (grants, as configured) of a set of effective roles, plus the implicit permissions. */
export function rolePermissions(roles: readonly string[], table: RoleTable, registry: PermissionRegistry): string[] {
  const held = new Set(implicitPermissions(registry))
  for (const name of roles) {
    for (const grant of own(table.roles, name)?.grant ?? []) {
      // A device permission is never a user's, also when a role table was built without `compileRoles`' checks.
      if (!own(registry.permissions, grant)?.device) held.add(grant)
    }
  }
  return [...held].sort()
}

/**
 * The roles that grant any of `wanted`: the roles themselves and every role inheriting one, directly or through
 * another role (when `editor` inherits `user`, the holders of `user` include those of `editor`). `roles` is the compiled
 * role table (`#auth/roles` `table.roles`) or any map of `inherit` lists.
 */
export function rolesGranting(roles: Readonly<Record<string, { inherit?: readonly string[] }>>, wanted: readonly string[]): string[] {
  const result = new Set(wanted)
  let grew = true
  while (grew) {
    grew = false
    for (const [name, role] of Object.entries(roles)) {
      if (!result.has(name) && (role.inherit ?? []).some(parent => result.has(parent))) {
        result.add(name)
        grew = true
      }
    }
  }
  return [...result].sort()
}

/** The most users `listRoleHolders` returns (and asks the role provider for) unless the caller passes a lower limit. */
export const ROLE_HOLDER_LIMIT = 1000

export interface CollectRoleHoldersInput {
  /** The roles asked about. */
  roles: readonly string[]
  /** The compiled roles, for inheritance (`#auth/roles` `table.roles`). */
  table: Readonly<Record<string, { inherit?: readonly string[] }>>
  /** At most this many holders (capped at {@link ROLE_HOLDER_LIMIT}). */
  limit?: number
  /** The role provider's `holders`; `undefined` when there is no provider or it cannot list holders. */
  holders?: (roles: string[], options: { limit: number }) => Promise<Array<number | string>>
  /** Whether the user still holds one of `roles` once every source is applied (their effective roles). */
  holds: (userId: number) => Promise<boolean>
  /** Called once with every candidate before `holds`, to load what `holds` reads in bulk. */
  prime?: (userIds: number[]) => Promise<void>
}

/**
 * The core of `listRoleHolders`: asks `holders` for the users with a stored role granting one of `roles` (inheritance
 * included), then keeps those `holds` confirms. Empty without `holders` (fail closed). The limit caps the stored
 * candidates, not the confirmed holders: when the provider returns `limit` candidates, the list may be cut, which is
 * logged as a warning.
 */
export async function collectRoleHolders(input: CollectRoleHoldersInput): Promise<number[]> {
  const wanted = [...new Set(input.roles.filter(role => typeof role === 'string' && role.length > 0))]
  const limit = Math.min(ROLE_HOLDER_LIMIT, Math.max(0, Math.floor(input.limit ?? ROLE_HOLDER_LIMIT)))
  if (!input.holders || !wanted.length || !limit) return []
  const candidates = await input.holders(rolesGranting(input.table, wanted), { limit })
  if (candidates.length >= limit) {
    console.warn(`[auth] the role provider returned ${limit} holders of ${wanted.join(', ')}, the limit: the list may be incomplete`)
  }
  const ids = [...new Set(candidates.map(Number))].filter(id => Number.isInteger(id) && id > 0).slice(0, limit)
  if (ids.length && input.prime) await input.prime(ids)
  const result: number[] = []
  for (const id of ids) {
    if (await input.holds(id)) result.push(id)
  }
  return result
}

/** Build errors of `oauthServer.settings.roleScopes`: role names that are not configured. */
export function validateRoleScopes(roleScopes: Readonly<Record<string, readonly string[]>>, table: RoleTable): string[] {
  return Object.keys(roleScopes)
    .filter(name => !Object.hasOwn(table.roles, name))
    .map(name => `\`roleScopes\` lists "${name}", which is not a configured role.`)
}

// ---------------------------------------------------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------------------------------------------------

/** `device` is a user-less principal (a phone, a kiosk): it only ever holds `device` permissions. */
export type PrincipalKind = 'session' | 'user-token' | 'oauth' | 'device'

export type DecisionCode = 'unauthorized' | 'session_required' | 'insufficient_scope' | 'forbidden'

/** Which step decided. `registry` and `credential` are the fail-closed steps 1-4. */
export type DecisionVia = 'registry' | 'credential' | 'before' | 'role' | 'policy'

export type Decision
  = | { allowed: true, status: 200, via: 'before' | 'role' | 'policy' }
    | { allowed: false, status: 401 | 403, code: DecisionCode, via: DecisionVia }

/** One `authorization:before` listener's outcome. `throw` (a listener failed) denies. */
export type BeforeVote = 'allow' | 'deny' | 'throw' | undefined

/** One policy's outcome: `throw` (a policy failed) denies. */
export interface PolicyOutcome {
  result: boolean | undefined | 'throw'
  /** Whether the policy also runs for a check without a record. */
  withoutRecord?: boolean
}

export interface DecisionPrincipal {
  kind: PrincipalKind
  /** A bearer credential's permissions, frozen at issue (a device's fixed list). Missing on a bearer: holds nothing. */
  permissions?: readonly string[]
  /** A token from a foreign issuer (`oauth-resource`): its `permissions` replace the user's roles (step 6). */
  foreign?: boolean
}

export interface DecideInput {
  permission: string
  registry: PermissionRegistry
  principal: DecisionPrincipal | null
  /** Outcomes of the `authorization:before` listeners. */
  before?: readonly BeforeVote[]
  /** The user's held list (`rolePermissions`): role grants and implicit permissions. Ignored for foreign tokens. */
  granted?: readonly string[]
  /** Whether the check is about a record. */
  hasRecord?: boolean
  /** Outcomes of the policies for this permission, module policies before host ones. */
  policies?: readonly PolicyOutcome[]
}

const deny = (status: 401 | 403, code: DecisionCode, via: DecisionVia): Decision => ({ allowed: false, status, code, via })

/**
 * Steps 1-4, which no hook or policy can widen: unknown permission, no principal, session-only permission on a bearer,
 * a bearer whose frozen permissions don't cover it. A device permission is only ever a device's, and a device only
 * holds device permissions its credential lists. `null` when they pass.
 */
export function precheck(permission: string, registry: PermissionRegistry, principal: DecisionPrincipal | null): Decision | null {
  const definition = own(registry.permissions, permission)
  if (!definition) return deny(403, 'forbidden', 'registry')
  if (!principal) return deny(401, 'unauthorized', 'credential')
  if (principal.kind === 'device') {
    if (definition.sessionOnly) return deny(403, 'session_required', 'credential')
    if (!definition.device || !(principal.permissions ?? []).includes(permission)) return deny(403, 'insufficient_scope', 'credential')
    return null
  }
  if (definition.device) return deny(403, 'forbidden', 'credential')
  if (principal.kind === 'session') return null
  if (definition.sessionOnly) return deny(403, 'session_required', 'credential')
  if (!holds(principal.permissions ?? [], permission, registry)) return deny(403, 'insufficient_scope', 'credential')
  return null
}

/** Combines the `authorization:before` listeners: any deny or throw denies, otherwise any allow allows. */
export function combineBefore(votes: readonly BeforeVote[]): 'allow' | 'deny' | undefined {
  if (votes.some(vote => vote === 'deny' || vote === 'throw')) return 'deny'
  return votes.includes('allow') ? 'allow' : undefined
}

/** Combines policies: any `false` or throw denies; `true` and `undefined` keep the result. */
export function combinePolicies(outcomes: readonly PolicyOutcome[], hasRecord: boolean): boolean {
  return outcomes
    .filter(outcome => hasRecord || outcome.withoutRecord)
    .every(outcome => outcome.result !== false && outcome.result !== 'throw')
}

/**
 * The evaluation order, on already-resolved inputs:
 * 1. unknown permission -> 403 forbidden; 2. no principal -> 401; 3. session-only on a bearer -> 403 session_required;
 * 4. bearer without the permission frozen in it -> 403 insufficient_scope; 5. `authorization:before` (deny wins, an
 * allow skips 6-7); 6. the user's roles (or a foreign token's permissions); 7. policies, which only refine a grant;
 * 8. the result.
 */
export function decide(input: DecideInput): Decision {
  const { permission, registry, principal } = input
  const early = precheck(permission, registry, principal)
  if (early) return early

  // A device has no user: the `authorization:before` hook (about users) never runs for it, and its list is all it holds.
  const device = principal!.kind === 'device'
  const before = device ? undefined : combineBefore(input.before ?? [])
  if (before === 'deny') return deny(403, 'forbidden', 'before')
  if (before === 'allow') return { allowed: true, status: 200, via: 'before' }

  const held = principal!.foreign || device ? principal!.permissions ?? [] : input.granted ?? []
  if (!holds(held, permission, registry)) return deny(403, 'forbidden', 'role')

  const hasRecord = input.hasRecord ?? false
  const policies = (input.policies ?? []).filter(outcome => hasRecord || outcome.withoutRecord)
  if (!combinePolicies(policies, hasRecord)) return deny(403, 'forbidden', 'policy')
  return { allowed: true, status: 200, via: policies.some(outcome => outcome.result === true) ? 'policy' : 'role' }
}

/** Collects `allow()` / `deny()` from hook listeners: the object the `authorization:before` context exposes. */
export function createBeforeCollector() {
  const votes: BeforeVote[] = []
  return {
    votes,
    allow: () => {
      votes.push('allow')
    },
    deny: () => {
      votes.push('deny')
    },
    /** Records a listener that threw. */
    fail: () => {
      votes.push('throw')
    },
    outcome: () => combineBefore(votes),
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Delegation (token minting, OAuth consent)
// ---------------------------------------------------------------------------------------------------------------------

export interface ScopeGrantContext {
  registry: PermissionRegistry
  namedScopes?: NamedScopes
  /** Whether the user may delegate one permission: steps 5-6 (before, roles), no policies. */
  canGrant: (permission: string) => boolean
  /** The user's effective roles, inheritance included. */
  roles: readonly string[]
  /** `oauthServer.settings.roleScopes`: the most each role may grant. Unset: no cap beyond permissions. */
  roleScopes?: Readonly<Record<string, readonly string[]>>
  /** Whether the client may receive wildcard scopes (`*`, `resource:*`). */
  wildcardScopes?: boolean
}

/** The union of `roleScopes` over the user's roles, or `undefined` when there is no cap. */
export function roleScopeCap(roles: readonly string[], roleScopes?: Readonly<Record<string, readonly string[]>>): string[] | undefined {
  if (!roleScopes) return undefined
  return [...new Set(roles.flatMap(role => own(roleScopes, role) ?? []))].sort()
}

/**
 * Whether `scope` lies within a `roleScopes` cap. Wildcards in the cap match as they do everywhere else: `*` and
 * `resource:*` never cover a sensitive permission, so a sensitive scope is only within a cap that names it. A named
 * scope without permissions (`openid`) is within a cap that names it or holds `*`.
 */
function withinCap(scope: string, cap: readonly string[], ctx: ScopeGrantContext): boolean {
  if (cap.includes(scope)) return true
  if (own(ctx.namedScopes, scope)) {
    const permissions = expandScopes([scope], ctx.registry, ctx.namedScopes)
    if (!permissions.length) return cap.includes(ANY_PERMISSION)
    return permissions.every(name => holds(cap, name, ctx.registry))
  }
  if (isWildcard(scope)) {
    const permissions = expandScopes([scope], ctx.registry)
    return permissions.length > 0 && permissions.every(name => holds(cap, name, ctx.registry))
  }
  const targets = own(ctx.registry.aliases, scope)
  return targets ? targets.every(name => holds(cap, name, ctx.registry)) : holds(cap, scope, ctx.registry)
}

/**
 * Whether a user may give `scope` to a token or client: it is known, a wildcard only for clients that allow them, it
 * lies within the union of the user's `roleScopes`, and the user may delegate every permission it expands to. A named
 * scope without permissions (`openid`) only needs the first three.
 */
export function scopeGrantable(scope: string, ctx: ScopeGrantContext): boolean {
  if (!isKnownScope(scope, ctx.registry, ctx.namedScopes)) return false
  if (isWildcard(scope) && !ctx.wildcardScopes) return false
  const cap = roleScopeCap(ctx.roles, ctx.roleScopes)
  if (cap && !withinCap(scope, cap, ctx)) return false
  const permissions = expandScopes([scope], ctx.registry, ctx.namedScopes)
  if (!permissions.length && !own(ctx.namedScopes, scope)) return false
  return permissions.every(permission => ctx.canGrant(permission))
}

// ---------------------------------------------------------------------------------------------------------------------
// Access and policies
// ---------------------------------------------------------------------------------------------------------------------

/** What `GET /api/auth/me/access` returns and the client's `can()` reads. */
export interface AccessDto {
  kind: PrincipalKind
  /** The credential's scopes; a session has none. */
  scopes: string[]
  /** Registered permissions a check without a record allows. */
  permissions: string[]
  /** Effective roles: for a session, or a token with the `profile` scope. */
  roles?: string[]
}

export type PolicyResult = boolean | undefined

export interface PolicyOptions {
  /** Also run for checks without a record. */
  withoutRecord?: boolean
}

/** What a server policy sees. The server binds `TEvent` to h3's event and the user/principal to auth's types. */
export interface PolicyContext<R = unknown, TEvent = unknown, TUser = unknown, TPrincipal = unknown> {
  event: TEvent
  user: TUser
  principal: TPrincipal
  record: R | undefined
  /** The result so far: always `true` when a policy runs, since policies refine a grant and never make one. */
  granted: boolean
}

/** A server policy: `false` denies, `true` and `undefined` keep the result. Throwing denies. */
export type PolicyFn<R = unknown, TEvent = unknown, TUser = unknown, TPrincipal = unknown>
  = (ctx: PolicyContext<R, TEvent, TUser, TPrincipal>) => PolicyResult | Promise<PolicyResult>

export interface PolicyDefinition<R = unknown, TEvent = unknown, TUser = unknown, TPrincipal = unknown> extends PolicyOptions {
  permission: string
  handler: PolicyFn<R, TEvent, TUser, TPrincipal>
}

/** The server `definePolicy` (wired in by the server runtime). */
export type DefinePolicy<TEvent = unknown, TUser = unknown, TPrincipal = unknown> = <R = unknown>(
  permission: Permission,
  handler: PolicyFn<R, TEvent, TUser, TPrincipal>,
  options?: PolicyOptions,
) => PolicyDefinition<R, TEvent, TUser, TPrincipal>

/** What a shared policy sees: the same on the server and in the client. */
export interface SharedPolicyContext<R = unknown, TUser = unknown> {
  user: TUser | null
  access: AccessDto | null
  record: R | undefined
  granted: boolean
}

/** A shared (client and server) policy. Synchronous, so the client's `can()` stays synchronous. */
export type SharedPolicyFn<R = unknown, TUser = unknown> = (ctx: SharedPolicyContext<R, TUser>) => PolicyResult

export interface SharedPolicyDefinition<R = unknown, TUser = unknown> extends PolicyOptions {
  permission: string
  handler: SharedPolicyFn<R, TUser>
  shared: true
}

/** Defines a policy that runs on the server and in the client. Throws on an invalid permission name. */
export function defineSharedPolicy<R = unknown, TUser = unknown>(
  permission: Permission,
  handler: SharedPolicyFn<R, TUser>,
  options: PolicyOptions = {},
): SharedPolicyDefinition<R, TUser> {
  const invalid = validatePermissionName(permission)
  if (invalid) throw new Error(`[auth] defineSharedPolicy: ${invalid}`)
  return { permission, handler, withoutRecord: options.withoutRecord ?? false, shared: true }
}

/** Whether a policy check is about a record: `null` counts as no record, like `undefined`. */
export function hasPolicyRecord(record: unknown): boolean {
  return record !== undefined && record !== null
}

/**
 * Runs shared policies synchronously into outcomes for `decide`/`combinePolicies`. A policy that throws or returns a
 * promise (it must be synchronous) counts as `throw`, which denies; a returned promise's rejection is swallowed so it
 * never surfaces as an unhandled rejection. A `null` record counts as no record.
 */
export function runSharedPolicies<R, TUser>(
  policies: readonly SharedPolicyDefinition<R, TUser>[],
  ctx: SharedPolicyContext<R, TUser>,
): PolicyOutcome[] {
  const withRecord = hasPolicyRecord(ctx.record)
  const context = withRecord ? ctx : { ...ctx, record: undefined }
  return policies.map((policy) => {
    if (!withRecord && !policy.withoutRecord) return { result: undefined, withoutRecord: false }
    try {
      const result: unknown = policy.handler(context)
      if (result === true || result === false || result === undefined) return { result, withoutRecord: policy.withoutRecord }
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        Promise.resolve(result).catch(() => {})
      }
      return { result: 'throw', withoutRecord: policy.withoutRecord }
    }
    catch {
      return { result: 'throw', withoutRecord: policy.withoutRecord }
    }
  })
}
