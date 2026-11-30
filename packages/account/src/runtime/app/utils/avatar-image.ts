// Turns a chosen photo into the avatar the server stores: a centre-cropped square, scaled to `size` pixels, as WebP
// (JPEG where the browser cannot encode WebP). Done in the browser so the upload is small and always square.

/** The side of the stored avatar, in pixels. */
export const AVATAR_SIZE = 512

/** Files above this are refused before decoding, so a huge photo never freezes the tab. */
export const AVATAR_MAX_SOURCE_BYTES = 20 * 1024 * 1024

/** The `accept` of the file input: the formats every browser decodes first, then any image. */
export const AVATAR_ACCEPT = 'image/png,image/jpeg,image/webp,image/*'

/** Why a chosen file cannot become an avatar. */
export type AvatarFileProblem = 'wrong_type' | 'too_large'

/** Thrown by {@link squareAvatar}; `problem` says why. */
export class AvatarImageError extends Error {
  constructor(public readonly problem: AvatarFileProblem) {
    super(problem)
    this.name = 'AvatarImageError'
  }
}

/** Checks a chosen file before it is decoded: an image of at most `maxBytes`. */
export function avatarFileProblem(file: Pick<File, 'type' | 'size'>, maxBytes = AVATAR_MAX_SOURCE_BYTES): AvatarFileProblem | null {
  if (!file.type.startsWith('image/')) return 'wrong_type'
  if (file.size > maxBytes) return 'too_large'
  return null
}

/**
 * The problem behind a failed upload, from the server's `data.code` (`unsupported_media_type`, `file_too_large`) or
 * else its status (415, 413), so the page can say it in the user's language; `null` for any other error.
 */
export function avatarUploadProblem(error: unknown): AvatarFileProblem | null {
  if (error instanceof AvatarImageError) return error.problem
  if (!error || typeof error !== 'object') return null
  const { statusCode, status, data } = error as { statusCode?: unknown, status?: unknown, data?: { data?: { code?: unknown } } }
  const code = data?.data?.code
  const httpStatus = statusCode ?? status
  if (code === 'unsupported_media_type' || httpStatus === 415) return 'wrong_type'
  if (code === 'file_too_large' || httpStatus === 413) return 'too_large'
  return null
}

/** The largest centred square of a `width` x `height` image: where to cut it (`sx`, `sy`) and its side. */
export function centreSquare(width: number, height: number): { sx: number, sy: number, side: number } {
  const side = Math.min(width, height)
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side }
}

/** The side of the output: `size`, or the image's own side when it is smaller (never scaled up). */
export function avatarOutputSide(side: number, size = AVATAR_SIZE): number {
  return Math.max(1, Math.min(side, size))
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))

/**
 * Decodes `file`, cuts the centred square, scales it to `size` pixels and encodes it as WebP (quality 0.85), or as JPEG
 * when the browser produced something else (Safari answers a WebP request with PNG). Throws {@link AvatarImageError}
 * for a file that is not an image, is too large, or cannot be decoded.
 */
export async function squareAvatar(file: File, size = AVATAR_SIZE): Promise<File> {
  const problem = avatarFileProblem(file)
  if (problem) throw new AvatarImageError(problem)

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  }
  catch {
    throw new AvatarImageError('wrong_type')
  }

  try {
    const { sx, sy, side } = centreSquare(bitmap.width, bitmap.height)
    const out = avatarOutputSide(side, size)
    const canvas = document.createElement('canvas')
    canvas.width = out
    canvas.height = out
    const context = canvas.getContext('2d')
    if (!context) throw new AvatarImageError('wrong_type')
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out)

    let blob = await encode(canvas, 'image/webp', 0.85)
    if (blob?.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', 0.85)
    if (!blob) throw new AvatarImageError('wrong_type')
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
    return new File([blob], `avatar.${ext}`, { type: blob.type })
  }
  finally {
    bitmap.close()
  }
}
