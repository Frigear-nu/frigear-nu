<script setup lang="ts">
import { findGeneralAssemblyEvent, generalAssemblyYear } from '#shared/assembly/year'

const props = defineProps<{ year?: string }>()
const t = useModuleT('generalAssembly')
const localePath = useLocalePath()
const eventLinks = useEventLinks()
const thisYear = useState('general-assembly:year', () => generalAssemblyYear(new Date()))
const catalogue = props.year ? undefined : await useEvents()
const assemblyEvent = computed(() => {
  if (!catalogue) return undefined
  const { ongoing, upcoming } = catalogue.grouped.value
  return findGeneralAssemblyEvent([...ongoing, ...upcoming])
})
const year = computed(() => props.year ?? (assemblyEvent.value ? generalAssemblyYear(assemblyEvent.value.startsAt) : thisYear.value))
</script>

<template>
  <ul>
    <li v-if="!props.year">
      <ProseA :href="assemblyEvent ? eventLinks.event(assemblyEvent.slug) : eventLinks.events()">
        {{ assemblyEvent ? t('registration', 'Meeting notice and registration') : t('events', 'Browse events for the next general assembly') }}
      </ProseA>
    </li>
    <li>
      <ProseA :href="localePath({ name: 'applications-year', params: { year } })">
        {{ t('applications', 'Project funding applications for {year}', { year }) }}
      </ProseA>
    </li>
    <li>
      <ProseA :href="localePath({ name: 'applicants-year', params: { year } })">
        {{ t('applicants', 'Board candidates for {year}', { year }) }}
      </ProseA>
    </li>
  </ul>
</template>
