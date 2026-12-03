// Typed paths of the module's HTTP routes, for app code, tests and docs (no string literals elsewhere).
// Also published as `@frigear-nu/users/api`: unlike `@frigear-nu/users/utils` (which carries the build-time
// `extendUsersAdmin`), it is safe to import from another module's app code.
import type { AdminUserDto, ProfileDto, UserPickerCreateInitial, UserPickerOption, UserTermsAcceptanceDto, UserTermsStatusDto, UsersPublicTerms } from '../../types'

export type { AdminUserDto, ProfileDto, UserPickerCreateInitial, UserPickerOption, UserTermsAcceptanceDto, UserTermsStatusDto, UsersPublicTerms }

// The phone number rule, so another module's form checks a number as the users routes do.
export { USER_PHONE_MAX_LENGTH, USER_PHONE_PATTERN } from './phone'
// The nickname and people number rules, the media opt-outs the admin list filters by, and "Name (nickname)".
export { USER_MEDIA_OPT_OUTS, USER_NICKNAME_MAX_LENGTH, USER_PEOPLE_NUMBER_MAX_LENGTH, normalizeUserPeopleNumber, userDisplayName } from './profile'
export type { UserMediaOptOut } from './profile'
// Uploaded avatars (`users.avatarUpload`): their limits, and the stored path made absolute for use outside the app.
export { USERS_AVATAR_FILE_PATTERN, USERS_AVATAR_TYPES, USERS_MAX_AVATAR_BYTES, USERS_MAX_AVATAR_DIMENSION, absoluteUserAvatarUrl, isUploadedUserAvatar, parseUploadedUserAvatar } from './avatar'

const base = '/api/users'
const adminBase = '/api/admin/users'

/** The users API: self-service under `/api/users`, staff under `/api/admin/users`. */
export const usersApi = {
  me: {
    /** `PATCH { name?, nickname?, avatar?, phone?, peopleNumber?, photoOptOut?, tagOptOut?, locale? }`: updates the caller's profile, answers the profile DTO. `profile:write` (implicit). */
    profile: `${base}/me`,
    /**
     * `PUT { locale, ifUnset? }`: sets the caller's language, answers the profile DTO. With `ifUnset: true` it only fills
     * an empty one (what the app does at sign-in and on a language switch). `profile:write` (implicit).
     */
    locale: `${base}/me/locale`,
    /** `PUT { email }`: changes the caller's email (or emails a confirmation link with `verifyEmailChange`). Session only. */
    email: `${base}/me/email`,
    /** `PUT { currentPassword, newPassword, confirmNewPassword }`: changes the caller's password. Session only. */
    password: `${base}/me/password`,
    /**
     * `GET`: the caller's terms (`UserTermsStatusDto`). `POST { version, locale? }`: accepts the current terms, answers
     * the status (409 `outdated_version` for another version). Session only, with `users.terms`.
     */
    terms: `${base}/me/terms`,
    /**
     * `PUT` multipart/form-data with the image in field `file` (PNG, JPEG or WebP, at most `users.maxAvatarBytes`):
     * stores it as the caller's avatar and answers the profile DTO, whose `avatar` is the image's absolute URL
     * (`usersApi.avatar`). 413 `file_too_large`, 415 `unsupported_media_type`, 400 without a file. `DELETE` removes the
     * caller's avatar (204). Both `profile:write`; only with `users.avatarUpload`.
     */
    avatar: `${base}/me/avatar`,
  },
  /** `GET`: an uploaded avatar (public, cached for good: every upload gets a new file name). Only with `users.avatarUpload`. */
  avatar: (userId: number | string, file: string) => `${base}/avatars/${encodeURIComponent(String(userId))}/${encodeURIComponent(file)}`,
  /** `GET ?code=`: read-only preview of an email change link (`verifyEmailChange`). */
  emailChange: `${base}/email-change`,
  /** `POST { code }`: confirms an email change; the signed-in owner only. */
  emailChangeConfirm: `${base}/email-change/confirm`,
  /** `GET ?code=` (preview) and `POST { code }` (restore the old address). The code is the proof, no sign-in needed. */
  emailChangeRevert: `${base}/email-change/revert`,
  admin: {
    /** `GET` (paginated list, `users:list`; `useTableQuery` keys plus `role`, `verified`, `mediaOptOut=photo|tag`) and `POST` (create, `users:create`, 201). */
    users: adminBase,
    /** `GET` (detail), `PATCH` (edit) and `DELETE` (204). */
    user: (id: number | string) => `${adminBase}/${encodeURIComponent(String(id))}`,
    /** `POST`: emails the sign-in link (or the verification email) again. */
    resend: (id: number | string) => `${adminBase}/${encodeURIComponent(String(id))}/resend`,
    /** `GET`: the user's terms acceptances, newest first (`UserTermsAcceptanceDto[]`, `users:pii`, with `users.terms`). */
    terms: (id: number | string) => `${adminBase}/${encodeURIComponent(String(id))}/terms`,
    /** `DELETE`: removes the user's avatar, uploaded or from a sign-in provider (204). `users:update`. */
    avatar: (id: number | string) => `${adminBase}/${encodeURIComponent(String(id))}/avatar`,
    /** `GET`: the newest sign-ups of the last 30 days (dashboard). */
    new: `${adminBase}/new`,
    /** `GET`: `UsersAdminStatsDto`, `{ total, newUsers, previous, days }` (dashboard; `previous` is the period before). */
    stats: `${adminBase}/stats`,
  },
} as const
