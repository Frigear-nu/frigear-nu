// Framework-agnostic helpers: safe to import from a module's `setup()`, server routes and tests.
export type {
  AuthCaller,
  AuthDevicePrincipal,
  AuthPrincipal,
  AuthPrincipalKind,
  AuthResolverFn,
  AuthStoredUser,
  AuthTokenInfo,
  AuthUser,
  AuthUserCreate,
  AuthUserStore,
  AuthUserUpdate,
  AuthorizationBeforeContext,
  AuthorizationRolesContext,
  AuthRoleProvider,
  AuthRoleRequirement,
  AuthRoleRequirementContext,
  AuthRoleSource,
  RequireUserOptions,
} from '../types'
export type { AuthResolverDefinition, AuthRouteRules, AuthScopeDto } from '../../types'
export type { AuthCreatedTokenDto, AuthPasskeyDto, AuthTokenDto } from '../../types'
export {
  addAuthResolver,
  addPermission,
  addPolicies,
  addRole,
  addRoleRequirement,
  addScope,
  addSessionUserFilter,
  guardPages,
  localizedRoutePatterns,
  registerAccess,
  setAuthUserStore,
  setDefaultRoles,
  setRoleProvider,
} from './build'
export type { GuardPagesOptions, PolicyFileRegistration, RegisterAccessOptions, RoleProviderRegistration, RoleRequirementRegistration, SessionUserFilterRegistration } from './build'
export { extendGrants, registeredGrantKinds } from './grants-build'
export type { GrantFieldMeta, GrantKindRegistration } from './grants'
export { defineAccess, defineRoles } from './access'
export { AUTH_REGISTER_EXTRAS_MAX_BYTES, AUTH_REGISTER_EXTRAS_MAX_KEYS, AUTH_WIDGET_AREAS } from './register-extras'
export type { AuthRegisterWidgetProps } from './register-extras'
export type { Access, AccessInput, AccessPermission, AccessPermissionName, AccessRole, AccessScope, HostRole, Permission, PermissionGrant, RoleName } from './access'
export { compileAccess, routeRulePermissions } from './access-compile'
export type { CompileAccessInput, CompiledAccess, RoleRegistration } from './access-compile'
export { authApi } from './api'
export { parseScopeString } from './scopes'
export {
  USER_TOKEN_PREFIX,
  generateUserToken,
  describeToken,
  hashToken,
  looksLikeJwt,
  parseBearer,
  shouldTouchLastUsed,
  tokenStatus,
} from './tokens'
export type { TokenStatus } from './tokens'
export {
  ANY_PERMISSION,
  ROLE_HOLDER_LIMIT,
  collectRoleHolders,
  combineBefore,
  combinePolicies,
  compileRoles,
  createBeforeCollector,
  createPermissionRegistry,
  decide,
  defineSharedPolicy,
  expandHeld,
  expandScopes,
  hasPolicyRecord,
  holds,
  holdsEveryUserPermission,
  implicitPermissions,
  isKnownPermission,
  isKnownScope,
  isWildcard,
  matches,
  mergeRoleContributions,
  permissionResource,
  precheck,
  resolveEffectiveRoles,
  resolvePermission,
  roleScopeCap,
  rolePermissions,
  rolesGranting,
  runSharedPolicies,
  scopeGrantable,
  validateGrant,
  validateNamedScopes,
  validatePermissionName,
  validateRoleScopes,
} from './permissions'
export type {
  AccessDto,
  BeforeVote,
  BuildResult,
  CollectRoleHoldersInput,
  CompileRolesInput,
  CompiledRole,
  DecideInput,
  Decision,
  DecisionCode,
  DecisionPrincipal,
  DecisionVia,
  DefinePolicy,
  EffectiveRoles,
  EffectiveRolesInput,
  NamedScopes,
  PermissionDefinition,
  PermissionRegistry,
  PolicyContext,
  PolicyDefinition,
  PolicyFn,
  PolicyOptions,
  PolicyOutcome,
  PolicyResult,
  PrincipalKind,
  ResolvedPermission,
  RoleContribution,
  RoleDefinition,
  RoleGrantOrigin,
  RoleGrantVia,
  RoleTable,
  ScopeDefinition,
  ScopeGrantContext,
  SharedPolicyContext,
  SharedPolicyDefinition,
  SharedPolicyFn,
} from './permissions'
export { matchRoute, normalizeRequestPath, pickAccessRouteRules, resolveAccessRouteRule } from './route-rules'
export type { AccessRouteRule } from './route-rules'
