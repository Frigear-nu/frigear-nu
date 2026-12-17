<script setup lang="ts">
import { computed, useAdminSearch, useAdminSearchGroups } from '#imports'

defineOptions({ name: 'AdminSearchProbePage' })

// Prints the palette's groups (the palette itself only renders once opened): the page's own source comes from here.
useAdminSearch({ id: 'page-actions', label: 'This page', items: [{ label: 'Probe action', onSelect: () => {} }] })
const { groups } = useAdminSearchGroups([{ id: 'manage', label: 'Manage', links: [{ label: 'Things', to: '/admin/things' }] }])
const summary = computed(() => JSON.stringify(groups.value.map(group => ({ id: group.id, label: group.label ?? null, items: group.items.map(item => item.label) }))))
</script>

<template>
  <pre id="search-probe">{{ summary }}</pre>
</template>
