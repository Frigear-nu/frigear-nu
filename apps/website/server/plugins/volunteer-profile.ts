import { schema } from '@nuxthub/db'
import type { AdminUserDto, UsersAdminListContext, UsersDtoContext } from '@frigear-nu/users'
import type { CrewMembersContext } from '@frigear-nu/crew'
import type { OperationWristbandsIdentitiesContext } from '@frigear-nu/operations'
import type { TeamsPublicMembersContext } from '@frigear-nu/teams'

// Frigear's volunteer profile (people number, photo and tagging opt-outs: `server/db/extend.sqlite.ts`) in the modules'
// responses. Every hook maps rows the module already loaded, or hands it SQL for its own query: none of them queries.
export default defineNitroPlugin((nitro) => {
  // The user DTOs: staff see the people number, the opt-outs and their badges; the user their own; refs the opt-outs.
  nitro.hooks.hook('users:dto', ({ kind, rows, dtos }: UsersDtoContext) => {
    rows.forEach((row, index) => {
      const dto = dtos[index]!
      // Staff DTOs may carry other listeners' badges already: ours go after them.
      Object.assign(dto, volunteerProfileDtoFields(kind, row, kind === 'admin' ? (dto as AdminUserDto).badges : undefined))
    })
  })

  // The staff users list: search by people number, filter by opt-out (`?mediaOptOut=photo|tag`).
  nitro.hooks.hook('users:admin:list', ({ query, search, filters }: UsersAdminListContext) => {
    const conditions = volunteerProfileListConditions(query, schema.users)
    search.push(...conditions.search)
    filters.push(...conditions.filters)
  })

  // An operation's crew list: the opt-outs as badges next to the name.
  nitro.hooks.hook('crew:members', ({ members, users }: CrewMembersContext) => {
    addVolunteerProfileBadges(members, users)
  })

  // The wristband import finds people by a `peopleNumber` column too.
  nitro.hooks.hook('operations:wristbands:identities', ({ identities }: OperationWristbandsIdentitiesContext) => {
    identities.push(volunteerProfileWristbandIdentity(schema.users))
  })

  // Public team and project pages hide the photo of someone who opted out of photos.
  nitro.hooks.hook('teams:public:members', ({ members, users }: TeamsPublicMembersContext) => {
    hidePhotoOptOutAvatars(members, users)
  })
})
