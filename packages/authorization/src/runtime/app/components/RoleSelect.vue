<script setup lang="ts">
import { computed, useFetch, useModuleT } from '#imports'
import { authorizationApi } from '../../utils/api'
import { useRoleLabel } from '../composables/useRoleLabel'

defineOptions({ name: 'RoleSelect' })

// A searchable select of the global roles, bound to a role name (`v-model`, may be empty). The roles admin route
// (`roles:read`) lists them when the caller may read it; otherwise, or when no role exists, the role is typed in.

const props = defineProps<{ disabled?: boolean, placeholder?: string }>()
const model = defineModel<string>({ default: '' })
const t = useModuleT('authorization')
const { roleLabel } = useRoleLabel()

const { data: roles, status } = useFetch<{ name: string, label: string, labelKey?: string | null }[]>(authorizationApi.admin.roles, {
  key: 'authorization:role-grant-options',
  server: false,
  lazy: true,
  default: () => [],
  onResponseError: () => {},
})
// Until the list answers, a disabled select stands in, so the field does not swap from a text input to a select.
const loading = computed(() => status.value === 'idle' || status.value === 'pending')
// Labels as the roles admin shows them (`labelKey`). A stored role the list does not know stays selectable.
const items = computed(() => {
  const known = (roles.value ?? []).map(role => ({ label: roleLabel({ label: role.label || role.name, labelKey: role.labelKey }), value: role.name }))
  const current = model.value
  return current && !known.some(item => item.value === current) ? [...known, { label: current, value: current }] : known
})
</script>

<template>
  <USelectMenu
    v-if="loading || (roles ?? []).length"
    :model-value="model || undefined"
    :items="items"
    value-key="value"
    class="w-full"
    :loading="loading"
    :disabled="props.disabled || loading"
    :placeholder="props.placeholder ?? t('roleSelect.placeholder', 'Choose a role')"
    :search-input="{ placeholder: t('roleSelect.search', 'Search roles') }"
    @update:model-value="(value: string) => model = value ?? ''"
  />
  <UInput
    v-else
    :model-value="model"
    class="w-full"
    :disabled="props.disabled"
    :placeholder="props.placeholder ?? t('roleSelect.typed', 'Role name, for example admin')"
    @update:model-value="(value: string | number) => model = String(value).trim()"
  />
</template>
