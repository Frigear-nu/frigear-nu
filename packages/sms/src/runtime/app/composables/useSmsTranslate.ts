import { translate } from '@frigear-nu/ui/translated'
import type { Translated } from '@frigear-nu/ui/translated'
import { useTranslatedFallbackLocale, useTranslatedLocale } from '#imports'

/** `tr(value)`: a translated text (a provider type's label) in the current locale. */
export function useSmsTranslate() {
  const locale = useTranslatedLocale()
  const fallback = useTranslatedFallbackLocale()
  return (value: Translated | null | undefined) => translate(value, locale.value, fallback.value)
}
