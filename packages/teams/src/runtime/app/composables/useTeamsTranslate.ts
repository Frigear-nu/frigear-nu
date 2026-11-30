import { teamKindLabel, translate } from '../../utils'
import type { TeamLadder, Translated } from '../../../types'
import { computed, useNuxtApp } from '#imports'

/** Locale for translated texts: `@nuxtjs/i18n`'s when installed, otherwise `en`. */
export function useTeamsLocale() {
  const nuxtApp = useNuxtApp() as { $i18n?: { locale?: { value?: string } } }
  return computed(() => nuxtApp.$i18n?.locale?.value ?? 'en')
}

/** The site's default locale: shown for texts that have no translation in the current locale. */
export function useTeamsFallbackLocale() {
  const nuxtApp = useNuxtApp() as { $i18n?: { defaultLocale?: string } }
  return computed(() => nuxtApp.$i18n?.defaultLocale ?? 'en')
}

type KindLadders = ReadonlyArray<Pick<TeamLadder, 'label' | 'description'> & { kind: string }> | null | undefined

/**
 * `tr(value)`: a translated text in the current locale, falling back to the default locale, then `en`, then any.
 * `tr.kindLabel(ladders, kind)` is a team kind's label (the ladder's `label`, else the key title-cased),
 * `tr.kindDescription(ladders, kind)` its description, and `tr.kindItems(ladders)` the items of a kind select.
 */
export function useTeamsTranslate() {
  const locale = useTeamsLocale()
  const fallback = useTeamsFallbackLocale()
  const tr = (value: Translated | null | undefined) => translate(value, locale.value, fallback.value)
  const ladderOf = (ladders: KindLadders, kind: string) => ladders?.find(item => item.kind === kind)
  const kindLabel = (ladders: KindLadders, kind: string) => teamKindLabel(ladderOf(ladders, kind), kind, tr)
  const kindDescription = (ladders: KindLadders, kind: string) => tr(ladderOf(ladders, kind)?.description) || undefined
  const kindItems = (ladders: KindLadders) => (ladders ?? []).map(ladder => ({
    label: kindLabel(ladders, ladder.kind),
    description: kindDescription(ladders, ladder.kind),
    value: ladder.kind,
  }))
  return Object.assign(tr, { kindLabel, kindDescription, kindItems })
}
