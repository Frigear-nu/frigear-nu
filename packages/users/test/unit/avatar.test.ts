import { describe, expect, it } from 'vitest'
import { USERS_AVATAR_FILE_PATTERN, absoluteUserAvatarUrl, isUploadedUserAvatar, parseUploadedUserAvatar, usersApi } from '../../src/runtime/utils/api'

describe('uploaded avatars', () => {
  const uploaded = usersApi.avatar(42, 'avatar-1a2b3c4d.webp')

  it('builds the paths of the avatar routes', () => {
    expect(usersApi.me.avatar).toBe('/api/users/me/avatar')
    expect(uploaded).toBe('/api/users/avatars/42/avatar-1a2b3c4d.webp')
    expect(usersApi.admin.avatar(42)).toBe('/api/admin/users/42/avatar')
  })

  it('knows an avatar uploaded here from any other', () => {
    expect(parseUploadedUserAvatar(uploaded)).toEqual({ userId: 42, file: 'avatar-1a2b3c4d.webp' })
    expect(isUploadedUserAvatar(uploaded)).toBe(true)
    // Stored absolute (on the site's origin); the bare path is still recognised.
    expect(parseUploadedUserAvatar(`https://app.example.test${uploaded}`)).toEqual({ userId: 42, file: 'avatar-1a2b3c4d.webp' })
    expect(parseUploadedUserAvatar(`http://127.0.0.1:3000${uploaded}`)).toEqual({ userId: 42, file: 'avatar-1a2b3c4d.webp' })
    for (const other of [null, undefined, '', 'https://example.com/a.png', `javascript://x${uploaded}`, `https://example.com/x${uploaded}`, `https://user@example.com${uploaded}`, `//example.com${uploaded}`, '/api/users/avatars/42/../x.png', '/api/users/avatars/x/avatar-1a2b3c4d.png', '/api/users/avatars/42/avatar-1a2b3c4d.svg', `${uploaded}?v=1`]) {
      expect(isUploadedUserAvatar(other), String(other)).toBe(false)
    }
    expect(USERS_AVATAR_FILE_PATTERN.test('avatar-1a2b3c4d.png')).toBe(true)
    expect(USERS_AVATAR_FILE_PATTERN.test('underlay-1a2b3c4d.png')).toBe(false)
  })

  it('makes an uploaded avatar absolute on the app origin and leaves any other alone', () => {
    expect(absoluteUserAvatarUrl(uploaded, 'https://app.example.test')).toBe('https://app.example.test/api/users/avatars/42/avatar-1a2b3c4d.webp')
    expect(absoluteUserAvatarUrl(uploaded, 'https://app.example.test/')).toBe('https://app.example.test/api/users/avatars/42/avatar-1a2b3c4d.webp')
    expect(absoluteUserAvatarUrl('https://cdn.example.test/a.png', 'https://app.example.test')).toBe('https://cdn.example.test/a.png')
    expect(absoluteUserAvatarUrl(`https://site.example.test${uploaded}`, 'https://app.example.test')).toBe(`https://site.example.test${uploaded}`)
    expect(absoluteUserAvatarUrl(null, 'https://app.example.test')).toBeNull()
    expect(absoluteUserAvatarUrl(uploaded, undefined)).toBe(uploaded)
  })
})
