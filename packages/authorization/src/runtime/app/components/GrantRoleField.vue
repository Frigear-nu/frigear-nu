<script setup lang="ts">
import { computed } from '#imports'
import type { RoleGrant } from '../../utils/grants'
import RoleSelect from './RoleSelect.vue'

defineOptions({ name: 'GrantRoleField' })

// The field of the `role` grant kind: one global role, picked with `<RoleSelect>`.

defineProps<{ disabled?: boolean }>()
const model = defineModel<RoleGrant>({ required: true })

const role = computed({
  get: () => model.value.role,
  set: (value: string) => {
    model.value = { kind: 'role', role: value }
  },
})
</script>

<template>
  <RoleSelect
    v-model="role"
    :disabled="disabled"
  />
</template>
