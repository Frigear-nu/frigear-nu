<script setup lang="ts">
// Public content and event pages share one card. The host can replace it with an explicit page or site image.
const props = defineProps<{ title: string, section?: string, date?: string, place?: string, image?: string }>()
const { data: config } = await useConfig()
const theme = useAppConfig().seo?.socialPreview
const site = useSiteConfig()
if (!props.image && !config.value?.seo?.image) {
  defineOgImage('BrandedPage', {
    title: props.title,
    section: props.section || site.name,
    logo: stringOrPropValue(config.value?.logo, 'light'),
    date: props.date,
    place: props.place,
    background: theme?.background,
    foreground: theme?.foreground,
    accent: theme?.accent,
  }, { alt: props.title })
}
</script>

<template>
  <slot />
</template>
