import { createResolver, defineNuxtModule } from 'nuxt/kit'
import { registerAccess } from '@frigear-nu/auth/utils'
import { extendWidgets } from '@frigear-nu/widget/utils'
import { assemblyAccess } from '../shared/assembly/access'

export default defineNuxtModule({
  meta: { name: 'website-assembly' },
  setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)
    registerAccess(nuxt, assemblyAccess)
    extendWidgets(nuxt, 'forms.admin.submission', {
      id: 'website.assembly-publication',
      component: resolver.resolve('../app/components/assembly/AssemblyPublication.vue'),
      permission: 'forms:manage',
    })
  },
})
