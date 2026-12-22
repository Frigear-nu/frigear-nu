import type { H3Event } from 'h3'
import type { LocaleRouting } from '@frigear-nu/module-kit/locale-path'
import type { SQL } from 'drizzle-orm'
import type { StatusBadgeItem } from '@frigear-nu/ui/types'

export type UsersMembershipFilterContext = {
  event: H3Event
  now: Date
  status?: 'active' | 'expired' | 'none'
  plan?: string
  condition?: SQL
  plans: { value: string, label: string }[]
  exportUrl?: string
}

/**
 * Context of `users:deleted`: a staff member deleted the user (`DELETE /api/admin/users/:id`). Modules that keep rows
 * about a user without a foreign key (wristbands, ...) remove them here. `event` is the request.
 */
export type UserDeletedContext = {
  event: H3Event
  userId: number
}

/**
 * Fields a host or another module adds to the `users` table and copies into the user DTOs (`AdminUserDto`, `ProfileDto`,
 * `UserRef`) in `users:dto`. It types both the rows that hook receives and the DTOs. Any key is allowed (typed
 * `unknown`); to type yours, augment the interface:
 *
 * ```ts
 * declare module '@frigear-nu/users' {
 *   interface UserDtoExtensions { externalId?: string | null }
 * }
 * ```
 */
export interface UserDtoExtensions {
  [key: string]: unknown
}

/**
 * A user row as `users:dto` receives it: every column of the merged `users` table except `password` and
 * `sessionVersion`. The module's own columns are typed loosely (`unknown`, except `id`); extension columns take their
 * type from `UserDtoExtensions`.
 */
export type UsersDtoRow = { id: number } & UserDtoExtensions

/** Which DTOs `users:dto` is filling: the staff DTOs, the caller's own profile, or the refs other modules show. */
export type UsersDtoKind = 'admin' | 'profile' | 'ref'

/**
 * Context of `users:dto`: called once per response with the whole batch, after the module built its DTOs. `rows[i]` is
 * the full user row (every column of the merged `users` table, host columns included; never `password` or
 * `sessionVersion`) that `dtos[i]` was built from. Copy what you need into the DTO (`Object.assign(dtos[i], ...)`);
 * never query here. `event` is the request (absent for refs loaded outside one).
 */
export type UsersDtoContext = {
  event?: H3Event
  kind: UsersDtoKind
  rows: UsersDtoRow[]
  dtos: (AdminUserDto | ProfileDto | UserRef)[]
}

/**
 * Context of `users:admin:list` (the staff users list and every export built on its query): `query` is the parsed query
 * string, unknown params included. Push conditions on the users table: `search` ones are ORed with the module's own
 * match of `q` (name, nickname, email; only used when `q` is set), `filters` are ANDed with the rest. They become part of the list's single query;
 * never query here.
 */
export type UsersAdminListContext = {
  event: H3Event
  query: Record<string, unknown>
  search: SQL[]
  filters: SQL[]
}

// The subset of settings composables/pages need to read on the client, exposed through
// `runtimeConfig.public.users`.
export type PublicModuleOptions = {
  /** Where the page of the signed-in user's profile lives; the email change confirmation link lands there. */
  profilePath?: string
  /** Whether `settings.mcp` is on. */
  mcp: boolean
  pages: { admin?: string }
  /** The terms people accept (`users.terms`), or `undefined` when the host does not track them. */
  terms?: UsersPublicTerms
  /** Whether users may upload a photo as their avatar (`avatarUpload`): the account page then offers it. */
  avatarUpload: boolean
  /** The largest avatar upload in bytes (`maxAvatarBytes`). */
  maxAvatarBytes: number
  /** How `@nuxtjs/i18n` puts locales in paths, for showing the site in the user's saved language. Only with i18n, not in client mode. */
  localeRouting?: LocaleRouting | null
}

/** The current terms, as the app sees them (`runtimeConfig.public.users.terms`). */
export type UsersPublicTerms = {
  /** The front matter `version` of the terms files. */
  version: string
  /** Where the terms are read (a path of the site, localised by the app). */
  url: string
  /** Where the privacy policy is read: linked next to the terms, not accepted. */
  privacyUrl?: string
}

/**
 * Where an acceptance was given: the registration form, the prompt a signed-in user gets for new terms, or another app
 * with the same terms, handed over at a frigear.nu login (the `terms` claim).
 */
export type UsersTermsSource = 'sign-up' | 'prompt' | 'oauth'

/** The server's terms config (`runtimeConfig.users.terms`): the public part plus the hash of every locale's file. */
export type UsersTermsRuntimeConfig = UsersPublicTerms & {
  /** SHA-256 (hex) of each locale's terms file, in the order of `users.terms.files` (the first is the fallback). */
  hashes: Record<string, string>
}

/** Context of `users:terms:accepted`: a user accepted the current terms (a history row was written). */
export type UsersTermsAcceptedContext = {
  userId: number
  version: string
  /** Epoch milliseconds. */
  acceptedAt: number
  source: UsersTermsSource
}

export type ModuleOptions = {
  /**
   * Users may upload a photo as their avatar (`PUT /api/users/me/avatar`). It is stored in NuxtHub Blob (the module
   * turns `hub.blob` on) and served by the public `GET /api/users/avatars/:userId/:file`; `users.avatar` holds its
   * absolute URL. Needs a blob binding (R2 on Cloudflare). Defaults to `false`: avatars are URLs only.
   */
  avatarUpload?: boolean
  /** The largest avatar upload in bytes. Defaults to 2 MB. */
  maxAvatarBytes?: number
  settings?: {
    /**
     * User administration for staff: list/create/edit users (`/api/admin/users`), a "new users" widget and an
     * admin page. Who may do what is decided by the permissions `users:read`, `users:list`, `users:create`,
     * `users:update`, `users:delete` and `users:manage` (grant them to roles). `page` is the admin page path
     * (`true` = `/admin/users`, `false` = no page).
     */
    admin?: boolean | { page?: string | boolean }
    /**
     * A new email address only takes effect once its owner confirms it: the emailed link opens the
     * `/auth/verify-email-change` page, where the signed-in owner presses "Confirm". The old address then gets a notice
     * with a link to the `/auth/revert-email-change` page. The pages need `@nuxt/ui`. Defaults to `false` (applied
     * immediately).
     */
    verifyEmailChange?: boolean
    /** Where a confirmed email change lands (`?email-changed=1`). Without it the confirm page shows the result itself. */
    profilePath?: string
    /** Expose the MCP tools of this module (`get-my-profile`) on the MCP endpoint. Needs `@frigear-nu/mcp`. Defaults to `false`. */
    mcp?: boolean
  }
  /**
   * Terms people accept, with an append-only history of who accepted which version when (`user_terms_acceptances`) and
   * the latest acceptance on the user (`acceptedTermsAt`, `acceptedTermsVersion`). Off unless set: no table, no
   * registration checkbox, no prompt. The version is the front matter `version` of the files, read at build time with
   * the SHA-256 of each file, so a stored hash proves which text was accepted. Signed-in users who have not accepted
   * the current version are asked to before they go on.
   */
  terms?: {
    /** The page of the terms (a path of the site, localised by the app). */
    url: string
    /** The page of the privacy policy, linked next to the terms (read, not accepted). */
    privacyUrl?: string
    /** The terms file of each locale, relative to the app's root (`{ en: 'content/en/legal/terms.md' }`). The first is the fallback. */
    files: Record<string, string>
  }
}

/** A user as the users admin API returns it (`GET /api/admin/users/:id`, create and edit): an allowlist, never the row. */
export type AdminUserDto = {
  id: number
  name: string
  /** What the user likes to be called; shown as "Name (nickname)". */
  nickname: string | null
  email: string
  avatar: string | null
  /** Only in the detail and edit responses, and only for a caller with `users:pii`. */
  phone?: string | null
  emailVerifiedAt: string | null
  lastLoginAt: string | null
  createdAt: string
  /** Badges the admin list shows next to the name (`StatusBadge`), added in `users:dto`. */
  badges?: StatusBadgeItem[]
} & UserDtoExtensions

/** The sign-up numbers of the admin dashboard (`GET /api/admin/users/stats`). */
export type UsersAdminStatsDto = {
  /** Every user. */
  total: number
  /** Signed up in the last `days` days. */
  newUsers: number
  /** Signed up in the `days` days before that, to compare with. */
  previous: number
  days: number
}

/**
 * A user as other modules show them (`loadUserRefs`, `searchUserRefs`): never a DTO on its own. `email` and `phone`
 * are personal data: copy them into a response only behind the caller's `:pii` permission. `users:dto` (`kind: 'ref'`)
 * may add fields.
 */
export type UserRef = {
  id: number
  name: string | null
  email: string | null
  avatar: string | null
  phone: string | null
  /** The user's language (`da`, `en-GB`), or `null`: messages to them use it, English when it is not set. */
  locale: string | null
  /** What the user likes to be called, or `null`. */
  nickname: string | null
} & UserDtoExtensions

/**
 * One person in `UserPicker`: what its search route answers (an array of these, or a page with `items`). `email` is
 * there only where the route lets the caller see it (`users:list` for the users route, a module's `:pii` elsewhere).
 */
export type UserPickerOption = {
  id: number
  name: string | null
  email?: string | null
  avatar?: string | null
}

/** What `UserPicker`'s "Create user" prefills: the search term, or what the host knows of the person (`openCreate(initial)`). */
export type UserPickerCreateInitial = { name?: string, email?: string, phone?: string }

/** The signed-in user's own profile, as the self-service routes return it. */
export type ProfileDto = {
  id: number
  name: string
  /** What the user likes to be called, or `null`. */
  nickname: string | null
  email: string
  avatar: string | null
  phone: string | null
  /** The user's language (`da`, `en-GB`), or `null`. Filled from the app's language at sign-in when unset. */
  locale: string | null
  emailVerifiedAt: string | null
} & UserDtoExtensions

/** The signed-in user's terms (`GET /api/users/me/terms`): the current version and what they accepted last. */
export type UserTermsStatusDto = {
  current: UsersPublicTerms
  /** The latest acceptance, or `null` when the user never accepted any terms. */
  accepted: { version: string, acceptedAt: string } | null
  /** Whether the latest acceptance is of the current version. */
  upToDate: boolean
}

/** One acceptance of a user's history (`GET /api/admin/users/:id/terms`, `users:pii`), newest first. */
export type UserTermsAcceptanceDto = {
  id: number
  version: string
  /** The locale of the text accepted. */
  locale: string
  /** SHA-256 (hex) of the terms file accepted. */
  contentHash: string
  acceptedAt: string
  source: UsersTermsSource
  /** A keyed hash (HMAC-SHA-256, hex) of the request's IP address, never the address; `null` without an address or key. */
  ipHash: string | null
  userAgent: string | null
}
