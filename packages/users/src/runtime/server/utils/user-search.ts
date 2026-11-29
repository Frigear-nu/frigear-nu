import { searchText } from '@frigear-nu/module-kit/server'

/** The columns `users.searchText` is built from. */
type UserSearchSource = { name?: string | null, nickname?: string | null }

/** `users.searchText` of a user: the name and the nickname, folded for search. */
export const userSearchTextOf = (user: UserSearchSource): string => searchText(user.name, user.nickname)

/**
 * `values` with the user's search column (`users.searchText`: the name and nickname folded for search) set whenever
 * `name` or `nickname` is written. Every write of either goes through it, so `searchUserRefs` finds `Øyvind` for
 * `øyvind` on sqlite. `current` is the stored user: the column it leaves out of `values` comes from there, so renaming
 * someone keeps their nickname searchable.
 */
export const withUserSearchText = <T extends UserSearchSource>(values: T, current?: UserSearchSource | null): T & { searchText?: string } => {
  const nameWritten = typeof values.name === 'string'
  const nicknameWritten = values.nickname !== undefined
  if (!nameWritten && !nicknameWritten) return values
  return {
    ...values,
    searchText: userSearchTextOf({
      name: nameWritten ? values.name : current?.name,
      nickname: nicknameWritten ? values.nickname : current?.nickname,
    }),
  }
}
