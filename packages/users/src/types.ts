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
}

export type ModuleOptions = {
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
  /** The person's id in an external system. Only in the detail and edit responses, and only with `users:pii`. */
  peopleNumber?: string | null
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
