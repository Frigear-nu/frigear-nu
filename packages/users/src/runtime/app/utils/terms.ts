// Sentences with links in them ("I accept the {terms} and have read the {privacy}."): translated as one string, so the
// word order stays the translator's, then cut into text and link parts the template renders.

/** A part of a sentence: plain text, or the link named by its placeholder. */
export type UsersTermsTextPart = { text: string } | { link: string }

const MARK = '\uE000'

/** The placeholder values to translate a sentence with, so `splitUsersTermsText` can find the links again. */
export function usersTermsLinkParams(...names: string[]): Record<string, string> {
  return Object.fromEntries(names.map(name => [name, `${MARK}${name}${MARK}`]))
}

/** `translated` (made with `usersTermsLinkParams`) cut into text and link parts, in order. */
export function splitUsersTermsText(translated: string): UsersTermsTextPart[] {
  // With a capturing group, every odd item of the split is a placeholder's name.
  return translated.split(new RegExp(`${MARK}([^${MARK}]+)${MARK}`))
    .map((piece, index): UsersTermsTextPart => index % 2 ? { link: piece } : { text: piece })
    .filter(part => 'link' in part || part.text)
}
