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

  return { updateProfileDetails, changeEmailAddress, changePassword, pending, error }
}
