// The nickname rule and the display name of `@frigear-nu/users`, framework free so the server schemas, the account and
// admin forms and other modules share them.

/** The longest nickname stored on a user. */
export const USER_NICKNAME_MAX_LENGTH = 50

/** How staff lists show a person: "Name (nickname)", or the name alone. */
export const userDisplayName = (user: { name: string | null | undefined, nickname?: string | null }): string => {
  const name = user.name ?? ''
  return user.nickname && user.nickname !== name ? `${name} (${user.nickname})` : name
}
