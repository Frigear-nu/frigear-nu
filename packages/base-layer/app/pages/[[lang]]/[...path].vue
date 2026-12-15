<script setup lang="ts">
import { UContainer } from '#components'

const { data } = await useCurrentPage()

if (!data.value) {
  throw createError({ status: 404, message: 'Page not found' })
}
const site = useSiteConfig()
const route = useRoute()
const localize = useLocalePath()
const home = computed(() => localize('/'))
useSchemaOrg(computed(() => route.path.replace(/\/$/, '') === home.value.replace(/\/$/, '')
  ? []
  : [defineBreadcrumb({
      itemListElement: [{ name: site.name, item: home.value }, { name: data.value?.title, item: route.path }],
    })]))
</script>

<template>
  <UPage>
    <PageSocialPreview
      v-if="data?.seo?.title || data?.title"
      :key="data.path"
      :title="data.seo?.title || data.title || ''"
      :section="data.seo?.section"
      :image="data.seo?.image"
    />
    <UContainer v-if="data && data.pageHeader">
      <UPageHeader
        v-bind="data.pageHeader"
        :ui="{ root: 'text-center', wrapper: 'lg:flex-col lg:items-center lg:justify-center' }"
      />
    </UContainer>
    <UPageBody>
      <component
        :is="data?.container ? UContainer : 'div'"
        v-if="data"
      >
        <ContentRenderer :value="data" />
      </component>
    </UPageBody>
  </UPage>
</template>
