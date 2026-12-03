<script setup lang="ts">
import type { AdminApplicationDto } from '../../../types'
import { computed, useFormat, useModuleT, useShortcut } from '#imports'

defineOptions({ name: 'OAuthDynamicClientSlideover' })

/**
 * A client that registered itself (CIMD, DCR), read-only: its metadata is the client's own. Staff can disable or delete it
 * from the row menu. Opened with `useOverlay()` by `useOAuthApplicationActions().edit`; closes with `false`.
 */
const props = defineProps<{ application: AdminApplicationDto }>()
const emit = defineEmits<{ close: [value: false] }>()

const t = useModuleT('oauthServer')
const format = useFormat()

// Read-only: ⌘↵ does nothing here, rather than reaching the page's "Add application" behind the slideover.
useShortcut(['meta', 'enter'], () => {}, { level: 'overlay' })

const sourceLabel = computed(() => props.application.source === 'cimd'
  ? t('admin.sources.cimd', 'Client metadata document')
  : t('admin.sources.dcr', 'Self-registered (DCR)'))

const items = computed(() => [
  { key: 'source', label: t('dynamic.source', 'Registered through'), value: sourceLabel.value },
  { key: 'clientId', label: t('dynamic.clientId', 'Client ID'), value: props.application.id },
  { key: 'metadataUrl', label: t('dynamic.metadataUrl', 'Metadata document'), value: props.application.metadataUrl },
  { key: 'redirectUris', label: t('dynamic.redirectUris', 'Redirect URIs'), value: props.application.redirectUris.join('\n') },
  { key: 'loginUrl', label: t('dynamic.clientUri', 'Website'), value: props.application.loginUrl },
  { key: 'status', label: t('dynamic.status', 'Status'), value: props.application.isActive ? t('dynamic.active', 'Active') : t('admin.disabled', 'Disabled') },
  { key: 'signedIn', label: t('admin.signedIn', 'Signed in'), value: props.application.activeGrants ?? 0 },
  { key: 'createdAt', label: t('dynamic.createdAt', 'Registered'), value: format.dateTime(props.application.createdAt) },
  { key: 'lastUsedAt', label: t('dynamic.lastUsedAt', 'Last used'), value: props.application.lastUsedAt ? format.dateTime(props.application.lastUsedAt) : null },
])
</script>

<template>
  <USlideover
    :title="application.name"
    :description="t('dynamic.description', 'This application registered itself. Its details come from the application and cannot be edited here.')"
    :ui="{ footer: 'justify-end gap-2' }"
    @update:open="(open: boolean) => { if (!open) emit('close', false) }"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <UAlert
          color="neutral"
          variant="subtle"
          icon="i-lucide-bot"
          :title="t('dynamic.noticeTitle', 'Registered by the application')"
          :description="t('dynamic.noticeDescription', 'Clients such as Claude, ChatGPT or VS Code register themselves when someone connects them. Disable or delete it from the row menu; unused ones are deleted automatically.')"
        />
        <DescriptionList
          :items="items"
          :empty="t('dynamic.none', 'None')"
        >
          <template #redirectUris>
            <ul class="flex flex-col gap-1">
              <li
                v-for="uri in application.redirectUris"
                :key="uri"
                class="font-mono text-xs break-all"
              >
                {{ uri }}
              </li>
            </ul>
          </template>
        </DescriptionList>
      </div>
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        :label="t('dynamic.close', 'Close')"
        @click="emit('close', false)"
      />
    </template>
  </USlideover>
</template>
