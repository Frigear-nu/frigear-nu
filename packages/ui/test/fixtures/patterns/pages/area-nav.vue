<script setup lang="ts">
import { AREA_SHELL } from '../../../../src/runtime/shared/area-shell'

// `?shell=all`: inside an app shell whose tabs lead to every section; `?shell=some`: to the first one only.
const shell = useRoute().query.shell
const links = [{ label: 'First section', to: '/area-nav' }, { label: 'Second section', to: '/other' }]
if (shell) provide(AREA_SHELL, { reaches: link => shell === 'all' || link.to === '/area-nav' })
</script>

<template>
  <AreaNavLayout
    :links="links"
    label="Area sections"
  >
    <p>area-page</p>
  </AreaNavLayout>
</template>
