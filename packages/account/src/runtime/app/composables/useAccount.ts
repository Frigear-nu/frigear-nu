import { usersApi } from '@frigear-nu/users/api'
import type { ProfileDto } from '@frigear-nu/users/api'
import { $fetch, ref, useUserSession } from '#imports'

export const useAccount = () => {
  const pending = ref(false)
  const error = ref<string | null>(null)

  async function withRequest<T>(request: () => Promise<T>, fallbackMessage: string): Promise<T> {
    pending.value = true
    error.value = null

    try {
      const result = await request()
      await useUserSession().fetch()
      return result
    }
    catch (err) {
      error.value = err instanceof Error ? err.message : fallbackMessage
      throw err
    }
    finally {
      pending.value = false
    }
  }

  /**
   * `avatar: null` (or `nickname`, `phone`, `peopleNumber`, `locale: null`) clears it; leaving it out keeps it. The
   * media opt-outs (`photoOptOut`, `tagOptOut`) are the user's own choices.
   */
  function updateProfileDetails(payload: {
    name?: string
    nickname?: string | null
    avatar?: string | null
    phone?: string | null
    peopleNumber?: string | null
    photoOptOut?: boolean
    tagOptOut?: boolean
    locale?: string | null
  }) {
    return withRequest(
      () => $fetch<ProfileDto>(usersApi.me.profile, { method: 'PATCH', body: payload }),
      'Failed to update your profile.',
    )
  }

  function changeEmailAddress(payload: { email: string }) {
    return withRequest(
      () => $fetch<ProfileDto & { verificationRequired: boolean }>(usersApi.me.email, { method: 'PUT', body: payload }),
      'Failed to change your email address.',
    )
  }

  function changePassword(payload: { currentPassword: string, newPassword: string, confirmNewPassword: string }) {
    return withRequest(
      () => $fetch<ProfileDto>(usersApi.me.password, { method: 'PUT', body: payload }),
      'Failed to change your password.',
    )
  }

  /**
   * Uploads `file` as the caller's avatar (`PUT multipart/form-data`, field `file`) and answers the profile DTO. Needs
   * `users.avatarUpload`. The server refuses other formats than PNG, JPEG and WebP (`415 unsupported_media_type`) and
   * files above `users.maxAvatarBytes` (`413 file_too_large`). `squareAvatar()` prepares a photo for it.
   */
  function uploadAvatar(file: Blob) {
    const body = new FormData()
    body.append('file', file)
    return withRequest(
      () => $fetch<ProfileDto>(usersApi.me.avatar, { method: 'PUT', body }),
      'Failed to upload your photo.',
    )
  }

  /** Removes the caller's avatar (and the uploaded image). Needs `users.avatarUpload`. */
  function removeAvatar() {
    return withRequest(
      () => $fetch(usersApi.me.avatar, { method: 'DELETE' }),
      'Failed to remove your photo.',
    )
  }

  return { updateProfileDetails, changeEmailAddress, changePassword, uploadAvatar, removeAvatar, pending, error }
}
