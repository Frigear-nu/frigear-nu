import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { notFound, validationError } from '@frigear-nu/module-kit/server'
import { isUploadedUserAvatar } from '../../../utils/avatar'
import { avatarField, localeField, nameField, nicknameField, peopleNumberField, phoneField } from '../../schemas'

const bodySchema = (locales: readonly string[]) => z.object({
  name: nameField().optional(),
  // `null` or an empty string clears the nickname; leaving it out keeps it.
  nickname: nicknameField().optional(),
  // `null` clears the avatar; leaving it out keeps it.
  avatar: avatarField().optional(),
  // `null` or an empty string clears the phone number; leaving it out keeps it.
  phone: phoneField().optional(),
  // The caller's id in an external system; `null` or an empty string clears it.
  peopleNumber: peopleNumberField().optional(),
  // The caller's own media choices: no photos of them as the main subject, no tagging online.
  photoOptOut: z.boolean().optional(),
  tagOptOut: z.boolean().optional(),
  // The user's language: one of the app's i18n locales (else a short BCP-47 tag); `null` or `''` clears it.
  locale: localeField(locales).optional(),
})

export default defineEventHandler(async (event) => {
  // `profile:write` (implicit): the caller's own name, nickname, avatar, phone number, people number, media opt-outs and
  // language, also through a token given that scope.
  const { user, kind } = await authorize(event, 'profile:write')
  const { name, nickname, avatar, phone, peopleNumber, photoOptOut, tagOptOut, locale } = await readValidatedBody(event, bodySchema(usersLocales()).parse)

  // The search column folds the name and the nickname: changing one needs the other as stored. A replaced avatar that
  // was uploaded here is deleted afterwards.
  const current = name !== undefined || nickname !== undefined || avatar !== undefined
    ? (await db.select({ name: schema.users.name, nickname: schema.users.nickname, avatar: schema.users.avatar }).from(schema.users).where(eq(schema.users.id, user.id)))[0]
    : undefined

  // An uploaded avatar is set by `PUT /me/avatar` only: here it may only be sent back as stored.
  if (isUploadedUserAvatar(avatar) && avatar !== current?.avatar) {
    throw validationError([{ path: ['avatar'], message: 'Upload a new avatar instead.' }])
  }

  const [updated] = await db.update(schema.users)
    .set({
      ...withUserSearchText({
        ...(name !== undefined ? { name } : {}),
        ...(nickname !== undefined ? { nickname } : {}),
      }, current),
      ...(avatar !== undefined ? { avatar } : {}),
      ...(phone !== undefined ? { phone } : {}),
      ...(peopleNumber !== undefined ? { peopleNumber } : {}),
      ...(photoOptOut !== undefined ? { photoOptOut } : {}),
      ...(tagOptOut !== undefined ? { tagOptOut } : {}),
      ...(locale !== undefined ? { locale } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.users.id, user.id))
    .returning()

  if (!updated) throw notFound('User not found.')
  if (avatar !== undefined && current?.avatar !== avatar) await deleteUserAvatar(current?.avatar, user.id)

  if (kind === 'session') await setUserSession(event, { user: mapUserToSession(updated) })

  return toProfileDto(updated)
})
