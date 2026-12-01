// Uploaded avatars (`users.avatarUpload`): the rules the routes check and the path a stored avatar has. Pure, so app
// code, other modules and tests share them through `@frigear-nu/users/api`.
import { IMAGE_TYPES } from '@frigear-nu/module-kit/image'

/** The image types an uploaded avatar may have (read from its bytes, never from the name or the browser's type). */
export const USERS_AVATAR_TYPES = IMAGE_TYPES

/** The default largest avatar upload: 2 MB (`users.maxAvatarBytes`). */
export const USERS_MAX_AVATAR_BYTES = 2 * 1024 * 1024

/** The widest and tallest avatar upload, in pixels. The account page sends 512 by 512. */
export const USERS_MAX_AVATAR_DIMENSION = 4096

/** The file name of a stored avatar: `avatar-<random suffix>.<png|jpg|webp>`, new for every upload. */
export const USERS_AVATAR_FILE_PATTERN = /^avatar-[0-9a-f]{4,64}\.(?:png|jpg|webp)$/

// An http(s) origin (optional: older rows and callers may hold the bare path), then the route's exact path.
const UPLOADED_AVATAR = /^(?:https?:\/\/[a-z0-9.-]+(?::\d{1,5})?)?\/api\/users\/avatars\/(\d{1,15})\/(avatar-[0-9a-f]{4,64}\.(?:png|jpg|webp))$/i

/**
 * The user id and file name of an avatar uploaded here, or `null` for anything else: a URL from a sign-in provider, a
 * pasted URL, nothing. `users.avatar` holds an uploaded avatar as an absolute URL of the route that serves it
 * (`https://<site>/api/users/avatars/<userId>/<file>`); the bare path is recognised too.
 */
export function parseUploadedUserAvatar(value: unknown): { userId: number, file: string } | null {
  if (typeof value !== 'string') return null
  const match = UPLOADED_AVATAR.exec(value)
  return match ? { userId: Number(match[1]), file: match[2]! } : null
}

/** Whether `value` is an avatar uploaded here (the URL or path of the avatar route), not a picture elsewhere. */
export function isUploadedUserAvatar(value: unknown): value is string {
  return parseUploadedUserAvatar(value) !== null
}

/**
 * The avatar as an absolute URL, for anything that leaves the app (OIDC `picture`, exports, other apps). Uploads are
 * stored absolute already; an uploaded avatar stored as a bare path is resolved against `origin` (the app's public
 * origin). Any other avatar is returned as it is; `null` stays `null`.
 */
export function absoluteUserAvatarUrl(avatar: string | null | undefined, origin: string | null | undefined): string | null {
  if (!avatar) return null
  if (!origin || !isUploadedUserAvatar(avatar)) return avatar
  try {
    return new URL(avatar, origin).href
  }
  catch {
    return avatar
  }
}
