import { describe, expect, it } from 'vitest'
import { AVATAR_MAX_SOURCE_BYTES, AvatarImageError, avatarFileProblem, avatarOutputSide, avatarUploadProblem, centreSquare } from '../../src/runtime/app/utils/avatar-image'

describe('avatar image', () => {
  it('cuts the largest centred square', () => {
    expect(centreSquare(1200, 800)).toEqual({ sx: 200, sy: 0, side: 800 })
    expect(centreSquare(800, 1201)).toEqual({ sx: 0, sy: 200, side: 800 })
    expect(centreSquare(512, 512)).toEqual({ sx: 0, sy: 0, side: 512 })
  })

  it('scales down to the avatar size but never up', () => {
    expect(avatarOutputSide(800)).toBe(512)
    expect(avatarOutputSide(200)).toBe(200)
    expect(avatarOutputSide(0)).toBe(1)
  })

  it('refuses files that are not images, or too large, before decoding', () => {
    expect(avatarFileProblem({ type: 'image/heic', size: 1000 })).toBeNull()
    expect(avatarFileProblem({ type: 'application/pdf', size: 1000 })).toBe('wrong_type')
    expect(avatarFileProblem({ type: '', size: 1000 })).toBe('wrong_type')
    expect(avatarFileProblem({ type: 'image/jpeg', size: AVATAR_MAX_SOURCE_BYTES + 1 })).toBe('too_large')
  })

  it('reads the server\'s refusals from data.code or the status', () => {
    expect(avatarUploadProblem({ statusCode: 415, data: { data: { code: 'unsupported_media_type' } } })).toBe('wrong_type')
    expect(avatarUploadProblem({ data: { data: { code: 'file_too_large' } } })).toBe('too_large')
    expect(avatarUploadProblem({ status: 413 })).toBe('too_large')
    expect(avatarUploadProblem(new AvatarImageError('wrong_type'))).toBe('wrong_type')
    expect(avatarUploadProblem({ statusCode: 500 })).toBeNull()
    expect(avatarUploadProblem(new Error('boom'))).toBeNull()
  })
})
