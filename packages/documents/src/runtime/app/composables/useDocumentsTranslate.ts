import { translate } from '@frigear-nu/ui/translated'
import type { Translated } from '@frigear-nu/ui/translated'
import { useTranslatedFallbackLocale, useTranslatedLocale } from '#imports'

/** `tr(value)`: a document's title or description in the current locale, falling back to the site's default locale. */
export function useDocumentsTranslate() {
  const locale = useTranslatedLocale()
  const fallback = useTranslatedFallbackLocale()
  return (value: Translated | null | undefined) => translate(value, locale.value, fallback.value)
}
