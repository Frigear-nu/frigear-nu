import { contentComponentsOf } from '../content/registry'
import type { ContentComponent } from '../content/registry'
import { computed, useAppConfig } from '#imports'

/**
 * The content components the app offers in `ContentEditor` (`appConfig.frigearUi.contentComponents`), and `find(name)`
 * for one by its Markdown name. Components that are not registered still round-trip; they get a plain card.
 */
export function useContentComponents() {
  const appConfig = useAppConfig()
  const components = computed<ContentComponent[]>(() => contentComponentsOf(appConfig))
  const find = (name: string) => components.value.find(component => component.name === name)
  return { components, find }
}
