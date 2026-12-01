import type { H3Event } from 'h3'
import { blob } from '#teams/image-blob'
import { apiError, badRequest, notConfigured, notFound, validationError } from '@frigear-nu/module-kit/server'
import { IMAGE_EXTENSIONS, IMAGE_TYPES, imageSize, sniffImageType } from '@frigear-nu/module-kit/image'
import type { ImageType } from '@frigear-nu/module-kit/image'

// Uploaded team images (`teams.imageUpload`), stored in NuxtHub Blob under `teams/<teamId>/`. `teams.image` holds the
// file name only (`image-<random>.<ext>`); the DTOs turn it into the public route that serves it
// (`GET /api/teams/images/:teamId/:file`). Without `imageUpload`, `#teams/image-blob` is `null`: nothing is stored, and
// the deletes do nothing. Modelled on the uploaded avatars of `@frigear-nu/users`.

/** The default largest image upload: 2 MB (`teams.maxImageBytes`). */
export const TEAMS_MAX_IMAGE_BYTES = 2 * 1024 * 1024

/** The widest and tallest image upload, in pixels. */
export const TEAMS_MAX_IMAGE_DIMENSION = 4096

/** Room for the multipart boundary and part headers around the image. */
const MULTIPART_ALLOWANCE = 16 * 1024

const blobPathname = (teamId: string, file: string) => `teams/${teamId}/${file}`

const contentTypeOf = (file: string): ImageType | undefined =>
  IMAGE_TYPES.find(type => file.endsWith(`.${IMAGE_EXTENSIONS[type]}`))

/** The largest image upload in bytes (`teams.maxImageBytes`, 2 MB by default). */
export function teamsMaxImageBytes(event: H3Event): number {
  const config = useRuntimeConfig(event) as unknown as { teams?: { maxImageBytes?: number } }
  return Number(config.teams?.maxImageBytes) || TEAMS_MAX_IMAGE_BYTES
}

/**
 * Reads an image from a multipart request (field `file`) and stores it for `teamId`; answers the stored file name. A
 * PNG, JPEG or WebP by its bytes (415 `unsupported_media_type`), at most `teams.maxImageBytes` (413 `file_too_large`)
 * and at most {@link TEAMS_MAX_IMAGE_DIMENSION} pixels each way (400 `image_too_large`). 501 without `imageUpload`.
 * Authorize the caller before calling it. `name: 'content'` stores an image of a project's page body (`content-<random>`),
 * served by the same route and deleted with the project's other files.
 */
export async function storeTeamImage(event: H3Event, teamId: string, options: { name?: 'image' | 'content' } = {}): Promise<string> {
  if (!blob) throw notConfigured('Team image uploads are not enabled.')
  if (!(getRequestHeader(event, 'content-type') ?? '').includes('multipart/form-data')) throw badRequest('Send the image as multipart/form-data.')
  // The body is read into memory: refuse a request that does not say how large it is, or says it is too large, first.
  const maxBytes = teamsMaxImageBytes(event)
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
  if (size.width > TEAMS_MAX_IMAGE_DIMENSION || size.height > TEAMS_MAX_IMAGE_DIMENSION) {
    throw apiError(400, 'image_too_large', `The image may be at most ${TEAMS_MAX_IMAGE_DIMENSION} pixels wide and high.`)
  }
  // A random suffix: every upload has a new name, so the route may let browsers cache an image for good.
  const saved = await blob.put(`${options.name ?? 'image'}.${IMAGE_EXTENSIONS[type]}`, file.data, { contentType: type, prefix: `teams/${teamId}`, addRandomSuffix: true })
  return saved.pathname.split('/').pop()!
}

/**
 * Sends a stored image (`GET /api/teams/images/:teamId/:file`): only an image type, `nosniff`, inline, cached for a
 * year (the name never changes). 404 when there is none. Validate `file` (`TEAM_IMAGE_FILE_PATTERN`) first.
 */
export async function serveTeamImage(event: H3Event, teamId: string, file: string) {
  const contentType = contentTypeOf(file)
  if (!blob || !contentType) throw notFound('There is no image.')
  const stored = await blob.get(blobPathname(teamId, file))
  if (!stored) throw notFound('There is no image.')
  setResponseHeader(event, 'content-type', contentType)
  setResponseHeader(event, 'content-disposition', 'inline')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  setResponseHeader(event, 'cache-control', 'public, max-age=31536000, immutable')
  return stored
}

/** Deletes one stored image file of a team. Logged, never thrown: the team's row already moved on. */
export async function deleteTeamImage(teamId: string, file: string | null | undefined): Promise<void> {
  if (!blob || !file) return
  await blob.del(blobPathname(teamId, file))
    .catch((error: unknown) => console.error('[teams] a team image could not be deleted', error))
}

/** Deletes every image file stored for a team (the team was deleted). Logged, never thrown. */
export async function deleteTeamImageFiles(teamId: string): Promise<void> {
  if (!blob) return
  try {
    let cursor: string | undefined
    do {
      const page = await blob.list({ prefix: `teams/${teamId}/`, cursor })
      if (page.blobs.length) await blob.del(page.blobs.map((stored: { pathname: string }) => stored.pathname))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
  }
  catch (error) {
    console.error(`[teams] the images of team ${teamId} could not be deleted`, error)
  }
}
