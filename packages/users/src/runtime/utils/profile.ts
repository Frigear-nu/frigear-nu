// The rules of the nickname and the people number of `@frigear-nu/users`, framework free so the server schemas, the
// account and admin forms and other modules (an import matching on the people number) share them.

/** The longest nickname stored on a user. */
export const USER_NICKNAME_MAX_LENGTH = 50

/** The longest people number (a person's id in an external system) stored on a user. */
export const USER_PEOPLE_NUMBER_MAX_LENGTH = 64

/** The media opt-outs a user can choose, as the admin list filters them (`?mediaOptOut=`). */
export const USER_MEDIA_OPT_OUTS = ['photo', 'tag'] as const
export type UserMediaOptOut = typeof USER_MEDIA_OPT_OUTS[number]

/** A people number as stored: trimmed, or `null` when empty. */
export const normalizeUserPeopleNumber = (value: string | null | undefined): string | null => value?.trim() || null

/** How staff lists show a person: "Name (nickname)", or the name alone. */
export const userDisplayName = (user: { name: string | null | undefined, nickname?: string | null }): string => {
  const name = user.name ?? ''
  return user.nickname && user.nickname !== name ? `${name} (${user.nickname})` : name
}
