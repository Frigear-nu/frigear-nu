<script setup lang="ts">
// `FormSelectField` inside `UFormField`, with the given form as its one item (`?id&slug&name`) and value (`?value`).
const route = useRoute()
const query = (key: string) => typeof route.query[key] === 'string' ? route.query[key] as string : undefined
const items = query('id') ? [{ id: query('id')!, slug: query('slug') ?? '', name: query('name') ?? '', status: 'draft' }] : undefined
const value = ref(query('value'))
</script>

<template>
  <main>
    <UFormField
      name="form"
      label="Form"
    >
      <FormSelectField
        v-model="value"
        :items="items"
        :value-key="query('key') === 'slug' ? 'slug' : 'id'"
      />
    </UFormField>
  </main>
</template>
