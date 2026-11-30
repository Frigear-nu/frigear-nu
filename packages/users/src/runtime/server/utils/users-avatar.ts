import type { H3Event } from 'h3'
import { blob } from '#users/avatar-blob'
import { apiError, badRequest, notConfigured, notFound, validationError } from '@frigear-nu/module-kit/server'
import { IMAGE_EXTENSIONS, IMAGE_TYPES, imageSize, sniffImageType } from '@frigear-nu/module-kit/image'
import type { ImageType } from '@frigear-nu/module-kit/image'
import { USERS_MAX_AVATAR_BYTES, USERS_MAX_AVATAR_DIMENSION, absoluteUserAvatarUrl, parseUploadedUserAvatar } from '../../utils/avatar'
import { usersApi } from '../../utils/api'

// Uploaded avatars (`users.avatarUpload`), stored in NuxtHub Blob under `avatars/<userId>/`. `users.avatar` holds the
// absolute URL of the public route that serves one (`https://<site>/api/users/avatars/<userId>/<file>`), never the blob
// pathname: absolute, because `UAvatar` hands a path to `@nuxt/image`, whose IPX provider looks for it in `public/`. Without
// `avatarUpload`, `#users/avatar-blob` is `null`: nothing is stored, and the deletes do nothing.

/** Room for the multipart boundary and part headers around the image. */
const MULTIPART_ALLOWANCE = 16 * 1024

const blobPathname = (userId: number | string, file: string) => `avatars/${userId}/${file}`

const contentTypeOf = (file: string): ImageType | undefined =>
  IMAGE_TYPES.find(type => file.endsWith(`.${IMAGE_EXTENSIONS[type]}`))

/** The largest avatar upload in bytes (`users.maxAvatarBytes`, 2 MB by default). */
export function usersMaxAvatarBytes(event: H3Event): number {
  return Number(useRuntimeConfig(event).public.users?.maxAvatarBytes) || USERS_MAX_AVATAR_BYTES
}

/** The origin uploaded avatars are served from: the configured site URL (`NUXT_PUBLIC_SITE_URL`), else the request's. */
export function usersAvatarOrigin(event: H3Event): string {
  return configuredAuthSiteOrigin(event) ?? getRequestURL(event).origin
}

/**
 * Reads an avatar from a multipart request (field `file`) and stores it for `userId`. Answers the absolute URL to store
 * in `users.avatar` (`usersAvatarOrigin`). The image must be a PNG, JPEG or WebP by its bytes (415 `unsupported_media_type`), at most
 * `users.maxAvatarBytes` (413 `file_too_large`) and at most `USERS_MAX_AVATAR_DIMENSION` pixels each way (400
 * `image_too_large`). Authorize the caller before calling it.
 */
export async function storeUserAvatar(event: H3Event, userId: number): Promise<string> {
  if (!blob) throw notConfigured('Avatar uploads are not enabled.')
  if (!(getRequestHeader(event, 'content-type') ?? '').includes('multipart/form-data')) throw badRequest('Send the image as multipart/form-data.')
  // The body is read into memory: refuse a request that does not say how large it is, or says it is too large, first.
  const maxBytes = usersMaxAvatarBytes(event)
  const tooLarge = () => apiError(413, 'file_too_large', `The image is larger than ${Math.round(maxBytes / 1024 / 1024 * 10) / 10} MB.`, { maxBytes })
  const length = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isFinite(length) || length <= 0 || length > maxBytes + MULTIPART_ALLOWANCE) throw tooLarge()
  const parts = await readMultipartFormData(event) ?? []
  const file = parts.find(part => part.name === 'file' && part.filename)
  if (!file) throw validationError([{ path: ['file'], message: 'Choose an image.' }], 'Missing file')
  if (file.data.byteLength > maxBytes) throw tooLarge()
  const bytes = new Uint8Array(file.data.buffer, file.data.byteOffset, file.data.byteLength)
  const type = sniffImageType(bytes)
  if (!type) throw apiError(415, 'unsupported_media_type', 'The image must be a PNG, JPEG or WebP.')
  const size = imageSize(bytes)
  if (!size || !size.width || !size.height) throw apiError(400, 'unreadable_image', 'The size of the image could not be read.')
  if (size.width > USERS_MAX_AVATAR_DIMENSION || size.height > USERS_MAX_AVATAR_DIMENSION) {
    throw apiError(400, 'image_too_large', `The image may be at most ${USERS_MAX_AVATAR_DIMENSION} pixels wide and high.`)
  }
  // A random suffix: every upload has a new name, so the route may let browsers cache an image for good.
  const saved = await blob.put(`avatar.${IMAGE_EXTENSIONS[type]}`, file.data, { contentType: type, prefix: `avatars/${userId}`, addRandomSuffix: true })
  const name = saved.pathname.split('/').pop()!
  return new URL(usersApi.avatar(userId, name), usersAvatarOrigin(event)).href
}

/**
 * Sends a stored avatar (`GET /api/users/avatars/:userId/:file`): only an image type, `nosniff`, inline, cached for a
 * year (the name never changes). 404 when there is none. Validate `file` (`USERS_AVATAR_FILE_PATTERN`) first.
 */
export async function serveUserAvatar(event: H3Event, userId: number, file: string) {
  const contentType = contentTypeOf(file)
  if (!blob || !contentType) throw notFound('There is no image.')
  const stored = await blob.get(blobPathname(userId, file))
  if (!stored) throw notFound('There is no image.')
  setResponseHeader(event, 'content-type', contentType)
  setResponseHeader(event, 'content-disposition', 'inline')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  setResponseHeader(event, 'cache-control', 'public, max-age=31536000, immutable')
  return stored
}

/**
 * Deletes the file of an avatar uploaded here for `ownerId`; any other avatar (a URL from a sign-in provider, another
 * user's upload, `null`) is left alone. A failure is logged, never thrown: the user's row already moved on.
 */
export async function deleteUserAvatar(avatar: string | null | undefined, ownerId: number): Promise<void> {
  const uploaded = parseUploadedUserAvatar(avatar)
  if (!blob || !uploaded || uploaded.userId !== Number(ownerId)) return
  await blob.del(blobPathname(uploaded.userId, uploaded.file))
    .catch((error: unknown) => console.error('[users] an avatar image could not be deleted', error))
}

/** Deletes every avatar file stored for `userId` (the user was deleted). Logged, never thrown. */
export async function deleteUserAvatarFiles(userId: number): Promise<void> {
  if (!blob) return
  try {
    let cursor: string | undefined
    do {
      const page = await blob.list({ prefix: `avatars/${userId}/`, cursor })
      if (page.blobs.length) await blob.del(page.blobs.map((stored: { pathname: string }) => stored.pathname))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
  }
  catch (error) {
    console.error(`[users] the avatar images of user ${userId} could not be deleted`, error)
  }
}

/**
 * The avatar as an absolute URL, for what leaves the app (an export, another app's API). Uploads are stored absolute;
 * this only resolves one stored as a bare path. Any other avatar is returned as it is.
 */
export function usersAvatarAbsoluteUrl(event: H3Event, avatar: string | null | undefined): string | null {
  return absoluteUserAvatarUrl(avatar, usersAvatarOrigin(event))
}
