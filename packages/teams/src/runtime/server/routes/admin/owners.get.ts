import { teamsAccess } from '../../../access'
import type { TeamsOwnerOptionsDto } from '../../../../types'

const LIMIT = 20

// The owner picker (`OwnerSelect`): owners of `type` by name (`q`, at most 20, ordered by name; no `q` lists the first
// ones), through `teams:owner:search`. With `id`, that one owner and its label through `teams:owner:resolve`, so an edit
// form shows the current owner's name (no items when it does not exist). `searchable` is `false` when no module answers
// for the type: the picker then falls back to typing the id. Staff only (`teams:manage`).
export default defineEventHandler(async (event): Promise<TeamsOwnerOptionsDto> => {
  await authorize(event, teamsAccess.permissions.manage)
  const query = await getValidatedQuery(event, teamOwnerOptionsQuery.parse)

  if (query.id) {
    const resolved = await resolveTeamsOwner(event, { type: query.type, id: query.id })
    return {
      items: resolved.exists ? [{ id: query.id, label: resolved.label ?? query.id }] : [],
      searchable: resolved.exists !== null,
    }
  }
  const { results, searchable } = await searchTeamsOwners(event, query.type, query.q ?? '', LIMIT)
  return { items: results.map(result => ({ id: result.id, label: result.label })), searchable }
})
