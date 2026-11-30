<script setup lang="ts">
import type { StaffHelpCategory } from '../utils/admin'
import { helpCenterApi } from '../../utils/api'
import { computed, errorMessage, useFetch, useHelpArticleActions, useModuleT, useQueryTab } from '#imports'

defineOptions({ name: 'HelpCenterAdminPage' })

// The staff page of the help center (opt-in with `pages.admin`): articles, categories and onboarding checklists in
// tabs, the tab kept in the URL (`?tab=`). The category list is fetched here because the article tab needs it too.
const t = useModuleT('helpCenter')
const articleActions = useHelpArticleActions()

const tab = useQueryTab(['articles', 'categories', 'checklists'] as const)

// Help categories only: FAQ categories and their questions live on the FAQ admin page, never here.
const { data: categories, status, error, refresh } = await useFetch<StaffHelpCategory[]>(helpCenterApi.admin.categories, {
  query: { kind: 'help' },
  key: 'help-center:admin:categories:help',
  default: () => [],
})
const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)
const loading = computed(() => status.value === 'pending' && !categories.value?.length)

const tabs = computed(() => [
  { label: t('admin.articles', 'Articles'), icon: 'i-lucide-file-text', value: 'articles' },
  { label: t('admin.categories', 'Categories'), icon: 'i-lucide-folder-open', value: 'categories' },
  { label: t('admin.checklists', 'Onboarding checklists'), icon: 'i-lucide-list-checks', value: 'checklists' },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="t('admin.title', 'Help center')"
      :description="t('admin.listDescription', 'Articles in categories, onboarding checklists and who has read what.')"
    >
      <template #actions>
        <TooltipButton
          v-if="!forbidden"
          variant="outline"
          color="neutral"
          icon="i-lucide-mail"
          :label="t('admin.sendTitle', 'Send articles')"
          :tooltip="t('admin.sendTitleHint', 'Email or text people links to articles they may read')"
          @click="articleActions.send()"
        />
      </template>
    </PageHeading>

    <UEmpty
      v-if="error && !categories?.length"
      :icon="forbidden ? 'i-lucide-lock' : 'i-lucide-circle-alert'"
      :title="forbidden ? t('admin.forbidden', 'You do not have access to the help center') : t('admin.loadFailed', 'The help center could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="forbidden ? [] : [{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else>
      <PageTabs
        v-model="tab"
        :items="tabs"
      />
      <!-- Articles and checklists await their lists: a boundary per tab shows a skeleton while one loads. -->
      <Suspense :key="tab">
        <HelpAdminArticles
          v-if="tab === 'articles'"
          :categories="categories ?? []"
        />
        <HelpAdminCategories
          v-else-if="tab === 'categories'"
          :categories="categories ?? []"
          :loading="loading"
          @changed="refresh"
        />
        <HelpAdminChecklists v-else />
        <template #fallback>
          <TableCard loading />
        </template>
      </Suspense>
    </template>
  </div>
</template>
