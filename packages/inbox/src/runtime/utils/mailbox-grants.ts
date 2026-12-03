import { PUBLIC_GRANT_KIND, SIGNED_IN_GRANT_KIND, checkGrantList } from '@frigear-nu/auth/grants'
import type { Grant, GrantRegistry } from '@frigear-nu/auth/grants'

/**
 * What is wrong with a mailbox's grants, as messages (empty: none): a grant of an unknown kind or an invalid one, a
 * `public` or `signed-in` grant (a mailbox holds outsiders' messages), and, unless `allowEmpty`, an empty list on a
 * platform mailbox (it must name who reads it; a team mailbox may leave it empty, its leads read it). Pure, so the
 * configured mailboxes and the demo data seed check them the same way.
 */
export function inboxMailboxGrantIssues(registry: GrantRegistry, ownerType: string, grants: readonly Grant[], options: { allowEmpty?: boolean } = {}): string[] {
  const issues = checkGrantList(registry, grants).map(issue => issue.message)
  if (grants.some(grant => grant.kind === PUBLIC_GRANT_KIND)) issues.push('A mailbox cannot be public.')
  if (grants.some(grant => grant.kind === SIGNED_IN_GRANT_KIND)) issues.push('A mailbox cannot be open to every signed-in user.')
  if (ownerType === 'platform' && !grants.length && !options.allowEmpty) issues.push('A platform mailbox must name the roles or teams that read it.')
  return issues
}
