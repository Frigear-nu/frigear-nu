import { formOptionsInjectionKey } from '#ui/composables/useFormField'
import { computed, provide, toValue } from '#imports'
import type { MaybeRefOrGetter } from '#imports'

/**
 * Makes every Nuxt UI control below the calling component read-only while `disabled` is true, the way a disabled
 * `UForm` does. A plain disabled `<fieldset>` is not enough: Nuxt UI's selects and number steppers react to pointer
 * events. A nested `UForm` (the preview) provides its own options, so it stays usable. The key comes through `#ui`, the
 * app's own Nuxt UI: a workspace package can resolve another copy, whose key would not match.
 */
export function useBuilderReadonly(disabled: MaybeRefOrGetter<boolean | undefined>) {
  provide(formOptionsInjectionKey, computed(() => ({ disabled: !!toValue(disabled) })))
}
