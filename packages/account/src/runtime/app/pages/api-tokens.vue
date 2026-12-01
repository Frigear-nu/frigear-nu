<script setup lang="ts">
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'
import { authApi } from '@frigear-nu/auth/api'
import type { ApiToken, ApiTokenScope } from '../utils/api-tokens'
import AccountApiTokenSlideover from '../components/Account/AccountApiTokenSlideover.vue'
import { mcpConnectTabs } from '../utils/mcp-connect'
import { $fetch, computed, ref, tableUi, useCachedFetch, useConfirmDialog, useCopyToClipboard, useErrorToast, useFormat, useLocaleLink, useModuleT, useOverlay, useRequestURL, useRuntimeConfig, useToast } from '#imports'

defineOptions({ name: 'AccountApiTokensPage' })

const t = useModuleT('account.apiTokens')
const toast = useToast()
const showError = useErrorToast()
const confirm = useConfirmDialog()
const format = useFormat()
const { copy } = useCopyToClipboard()
const overlay = useOverlay()
const createSlideover = overlay.create(AccountApiTokenSlideover, { destroyOnClose: true })

// Revisits reuse the last response (`refresh()` after create/revoke always asks the server); the scope catalogue only
// changes with a deploy, so it is reused until the page is reloaded.
const { data: tokens, refresh, status } = await useCachedFetch<ApiToken[]>(authApi.me.tokens, { key: 'account-api-tokens', ttl: 60_000 })
const { data: scopes } = await useCachedFetch<ApiTokenScope[]>(authApi.scopes, { key: 'account-api-token-scopes' })

// The plaintext token exists only in the response to the create call; it is shown once, then dropped.
const revealed = ref<{ name: string, token: string } | null>(null)

async function onCreate() {
  const created = await createSlideover.open({ scopes: scopes.value ?? [] })
  if (!created) return
  revealed.value = { name: created.name, token: created.token }
  toast.add({ title: t('created', 'Token created'), description: created.name, color: 'success', icon: 'i-lucide-check' })
  await refresh()
}

const copyToken = () => revealed.value && copy(revealed.value.token, t('copied', 'Token copied.'))

async function onRevoke(token: ApiToken) {
  const confirmed = await confirm({
    title: t('revokeConfirm.title', 'Revoke {name}?', { name: token.name }),
    description: t('revokeConfirm.description', 'Scripts and tools using this token stop working immediately. This cannot be undone.'),
    confirmText: t('revoke', 'Revoke token'),
    destructive: true,
  })
  if (!confirmed) return
  try {
    await $fetch(authApi.me.token(token.id), { method: 'DELETE' })
    toast.add({ title: t('revoked', 'Token revoked.'), description: token.name, color: 'success', icon: 'i-lucide-check' })
    await refresh()
  }
  catch (e) {
    showError(e, t('revokeError', 'Could not revoke the token.'))
  }
}

const tokenMenu = (token: ApiToken): DropdownMenuItem[][] => token.status === 'revoked'
  ? []
  : [[{ label: t('revoke', 'Revoke token'), icon: 'i-lucide-ban', color: 'error', onSelect: () => onRevoke(token) }]]

const columns = computed<TableColumn<ApiToken>[]>(() => [
  { accessorKey: 'name', header: t('list.name', 'Name') },
  { accessorKey: 'scopes', header: t('scopes.label', 'Scopes') },
  { accessorKey: 'createdAt', header: t('list.createdColumn', 'Created') },
  { accessorKey: 'lastUsedAt', header: t('list.lastUsedColumn', 'Last used') },
  { accessorKey: 'expiresAt', header: t('list.expiresColumn', 'Expires') },
  { id: 'actions', meta: { class: { td: 'w-px text-right' } } },
])

// `ok` is not one of `statusColor`'s live states, `expired` needs attention; `revoked` stays neutral.
const tokenStatusColors = { ok: 'success', expired: 'warning' } as const

// The token is only ever inlined into a snippet while it is revealed; afterwards the snippets show a placeholder.
// `public.mcpModules` (the route, and whether MCP clients sign in with OAuth) comes from `@frigear-nu/mcp`, which Users
// installs with `settings.mcp`; this module does not depend on it, so it is read loosely.
const publicConfig = useRuntimeConfig().public
const mcpConfig = (publicConfig as { mcpModules?: { route?: string, oauth?: boolean } }).mcpModules
const mcpEnabled = publicConfig.users?.mcp === true
const mcpOAuth = mcpConfig?.oauth === true
const mcpUrl = `${useRequestURL().origin}${mcpConfig?.route || '/mcp'}`
// Clients that signed in get refresh tokens of `@frigear-nu/oauth-server`, listed (and signed out) under the Security
// page's Signed-in apps.
const { localize } = useLocaleLink()
const securityPath = publicConfig.account?.pages?.security
const signedInAppsLink = mcpOAuth && publicConfig.account?.signedInApps && securityPath ? `${localize(securityPath)}#signed-in-apps` : undefined
const tokenPlaceholder = '<your-api-token>'
const shownToken = computed(() => revealed.value?.token ?? tokenPlaceholder)
const connectTabs = computed(() => mcpConnectTabs({ url: mcpUrl, oauth: mcpOAuth, token: shownToken.value, t }))
const activeConnect = ref(connectTabs.value[0]?.value ?? '')
const activeTab = computed(() => connectTabs.value.find(tab => tab.value === activeConnect.value) ?? connectTabs.value[0])
</script>

<template>
  <div class="flex flex-col gap-4">
    <AccountHeader>
      <template #actions>
        <TooltipButton
          icon="i-lucide-plus"
          :label="t('create.submit', 'Create API token')"
          :tooltip="t('create.submitHint', 'Make a token for scripts and tools; it is shown only once')"
          @click="onCreate"
        />
      </template>
    </AccountHeader>

    <UAlert
      v-if="revealed"
      color="success"
      variant="subtle"
      icon="i-lucide-key-round"
      :title="t('reveal.title', 'Copy your new token now')"
      :description="t('reveal.description', 'This is the only time it is shown. If you lose it, create a new one.')"
    >
      <template #actions>
        <UInput
          :model-value="revealed.token"
          readonly
          class="w-full sm:w-96"
          :aria-label="t('reveal.label', 'New token')"
          @focus="($event.target as HTMLInputElement).select()"
        />
        <UButton
          icon="i-lucide-copy"
          :label="t('copy', 'Copy token')"
          @click="copyToken"
        />
        <UButton
          color="neutral"
          variant="ghost"
          :label="t('reveal.done', 'Done')"
          @click="revealed = null"
        />
      </template>
    </UAlert>

    <TableCard
      :title="t('list.title', 'Your tokens')"
      :description="t('list.description', 'Tokens let scripts and tools such as MCP clients act as you. Revoke one to stop it working immediately.')"
      :loading="status === 'pending' && !tokens"
      :refreshing="status === 'pending' && !!tokens"
    >
      <UTable
        :data="tokens ?? []"
        :columns="columns"
        :ui="tableUi({ tr: '' })"
      >
        <template #name-cell="{ row }">
          <TableIdentity
            :title="row.original.name"
            :description="`${row.original.prefix}…${row.original.last4}`"
          >
            <template #badges>
              <StatusBadge
                :status="row.original.status"
                :label="t(`status.${row.original.status}`, row.original.status)"
                :colors="tokenStatusColors"
                size="sm"
              />
            </template>
          </TableIdentity>
        </template>
        <template #scopes-cell="{ row }">
          <span class="text-muted">{{ row.original.scopes.join(', ') }}</span>
        </template>
        <template #createdAt-cell="{ row }">
          <span class="tabular-nums">{{ format.date(row.original.createdAt) }}</span>
        </template>
        <template #lastUsedAt-cell="{ row }">
          <span
            v-if="row.original.lastUsedAt"
            class="tabular-nums"
          >{{ format.date(row.original.lastUsedAt) }}</span>
          <span
            v-else
            class="text-dimmed"
          >{{ t('list.neverUsed', 'Never') }}</span>
        </template>
        <template #expiresAt-cell="{ row }">
          <span
            v-if="row.original.expiresAt"
            class="tabular-nums"
          >{{ format.date(row.original.expiresAt) }}</span>
          <span
            v-else
            class="text-dimmed"
          >{{ t('expiry.never', 'No expiry') }}</span>
        </template>
        <template #actions-cell="{ row }">
          <RowMenu
            v-if="row.original.status !== 'revoked'"
            :items="tokenMenu(row.original)"
            :subject="row.original.name"
          />
        </template>
        <template #empty>
          <UEmpty
            variant="naked"
            icon="i-lucide-key-round"
            :title="t('list.empty', 'You have not created any tokens yet.')"
            :actions="[{ label: t('create.submit', 'Create API token'), icon: 'i-lucide-plus', onClick: onCreate }]"
          />
        </template>
      </UTable>
    </TableCard>

    <SectionCard
      v-if="mcpEnabled"
      :title="t('connect.title', 'Connect to MCP')"
      :description="mcpOAuth
        ? t('connect.descriptionOAuth', 'Use your account from an AI assistant: add the URL in the app, then sign in. An API token is only needed for clients that cannot sign in, and is filled into the commands right after you create it.')
        : t('connect.description', 'Use your account from an AI assistant. Your API token is only filled into the commands right after you create it.')"
    >
      <div class="flex min-w-0 flex-col gap-3">
        <PageTabs
          v-model="activeConnect"
          :items="connectTabs.map(tab => ({ label: tab.label, value: tab.value }))"
        />
        <template v-if="activeTab">
          <p class="text-sm text-muted">
            {{ activeTab.steps }}
          </p>
          <div class="relative min-w-0">
            <pre class="max-w-full whitespace-pre-wrap break-all rounded-md bg-elevated p-3 pr-12 text-sm"><code>{{ activeTab.code }}</code></pre>
            <TooltipButton
              class="absolute right-2 top-2"
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-copy"
              :tooltip="t('copySnippetHint', 'Copy this command to your clipboard')"
              @click="copy(activeTab.code, t('copiedSnippet', 'Copied.'))"
            />
          </div>
          <template v-if="activeTab.extraCode">
            <p class="text-sm text-muted">
              {{ activeTab.extraSteps }}
            </p>
            <div class="relative min-w-0">
              <pre class="max-w-full whitespace-pre-wrap break-all rounded-md bg-elevated p-3 pr-12 text-sm"><code>{{ activeTab.extraCode }}</code></pre>
              <TooltipButton
                class="absolute right-2 top-2"
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-lucide-copy"
                :tooltip="t('copySnippetHint', 'Copy this command to your clipboard')"
                @click="copy(activeTab.extraCode, t('copiedSnippet', 'Copied.'))"
              />
            </div>
          </template>
        </template>
        <p
          v-if="signedInAppsLink"
          class="text-sm text-muted"
        >
          {{ t('connect.signedInApps', 'Apps you connect by signing in are listed under Signed-in apps on the Security page, where you can sign them out.') }}
          <ULink
            :to="signedInAppsLink"
            class="text-primary"
          >
            {{ t('connect.signedInAppsLink', 'Open signed-in apps') }}
          </ULink>
        </p>
      </div>
    </SectionCard>
  </div>
</template>
