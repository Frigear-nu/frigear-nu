import type { H3Event } from 'h3'

/**
 * Context of `users:deleted`: a staff member deleted the user (`DELETE /api/admin/users/:id`). Modules that keep rows
 * about a user without a foreign key (wristbands, ...) remove them here. `event` is the request.
 */
export type UserDeletedContext = {
  event: H3Event
  userId: number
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
  /** The person's id in an external system (not personal data: every staff member who sees the user sees it). */
  peopleNumber: string | null
  /** The user asked not to be photographed as the main subject (crowd shots can still include them). */
  photoOptOut: boolean
  /** The user asked not to be tagged in posts and photos online. */
  tagOptOut: boolean
  emailVerifiedAt: string | null
  lastLoginAt: string | null
  createdAt: string
}

/**
 * A user as other modules show them (`loadUserRefs`, `searchUserRefs`): never a DTO on its own. `email` and `phone`
 * are personal data: copy them into a response only behind the caller's `:pii` permission. The media opt-outs are for
 * the staff and leads who plan photos and posts.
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
  /** No photos with the user as the main subject (their own choice). */
  photoOptOut: boolean
  /** No tagging of the user in posts and photos online (their own choice). */
  tagOptOut: boolean
}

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
  /** The user's id in an external system (e.g. an event's volunteer system), or `null`. */
  peopleNumber: string | null
  /** No photos with the user as the main subject. Crowd shots where they are not the focus can still include them. */
  photoOptOut: boolean
  /** No tagging of the user in posts and photos online. */
  tagOptOut: boolean
  /** The user's language (`da`, `en-GB`), or `null`. Filled from the app's language at sign-in when unset. */
  locale: string | null
  emailVerifiedAt: string | null
}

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

/** A seeded persona (`defineSeedConfig({ personas })`, or the neutral defaults) and the user row planned for it. */
export type UsersSeedPersona = {
  key: string
  /** Global roles from the persona (`@frigear-nu/authorization` seeds them). */
  roles: string[]
  /** The persona as the app configured it, with any keys other modules' seeds read (`team`, `teamRole`). */
  config: Readonly<Record<string, unknown>>
  user: { id: number, email: string, name: string, createdAt: Date }
}

/** What the users seed offers other seeds, as `ctx.services.users`. */
export type UsersSeedServices = {
  /** Every persona, in config order. Filled by the users seed's plan: call it from a seed that depends on `users`. */
  personas: () => UsersSeedPersona[]
  /** The persona with this key; throws when there is none. */
  persona: (key: string) => UsersSeedPersona
  /** Used by the users seed itself to record its personas. */
  addPersona: (persona: UsersSeedPersona) => void
}

declare module '@frigear-nu/module-kit/seed' {
  interface SeedServices {
    users: UsersSeedServices
  }
}
