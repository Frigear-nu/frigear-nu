<script setup lang="ts">
import type { BreadcrumbItem, TableColumn } from '@nuxt/ui'
import type { DocumentDto, DocumentsBrowseDto } from '../../../types'
import { documentsApi } from '../../utils/api'
import { documentIconOf, formatDocumentSize } from '../../utils/display'
import { computed, errorMessage, h, navigateTo, resolveComponent, tableUi, useDocumentActions, useDocumentsTranslate, useFetch, useFormat, useLocaleLink, useModuleT, useRoute, useRuntimeConfig } from '#imports'

defineOptions({ name: 'DocumentsBrowsePage' })

// The documents a signed-in person may see, folder by folder (`?folder=<id>`): folders open in place, files download.
// A folder that is hidden from them answers 404, the same as one that does not exist.
const t = useModuleT('documents')
const tr = useDocumentsTranslate()
const format = useFormat()
const { localize } = useLocaleLink()
const actions = useDocumentActions()
const route = useRoute()
const config = useRuntimeConfig().public as { documents?: { pages?: { browse?: string } }, dashboard?: { pages?: { home?: string } } }
const basePath = config.documents?.pages?.browse ?? route.path

const folderId = computed(() => typeof route.query.folder === 'string' && route.query.folder ? route.query.folder : undefined)
const folderLink = (id?: string) => localize(id ? `${basePath}?folder=${encodeURIComponent(id)}` : basePath)

const { data, status, error, refresh } = await useFetch<DocumentsBrowseDto>(documentsApi.browse, {
  query: computed(() => folderId.value ? { parent: folderId.value } : {}),
  key: computed(() => `documents:browse:${folderId.value ?? ''}`),
})
const loading = computed(() => status.value === 'pending' && !data.value)
const missing = computed(() => error.value?.statusCode === 404)

const heading = computed(() => data.value?.folder ? tr(data.value.folder.title) : t('browse.title', 'Documents'))
const breadcrumb = computed<BreadcrumbItem[] | undefined>(() => {
  if (!folderId.value) return undefined
  const above = (data.value?.breadcrumb ?? []).slice(0, -1)
  return [
    { label: t('browse.title', 'Documents'), icon: 'i-lucide-folder-open', to: folderLink() },
    ...above.map(folder => ({ label: tr(folder.title), to: folderLink(folder.id) })),
  ]
})
const upLink = computed(() => {
  const above = (data.value?.breadcrumb ?? []).slice(0, -1)
  return folderLink(above.at(-1)?.id)
})

function open(document: DocumentDto) {
  if (document.kind === 'folder') return navigateTo(folderLink(document.id))
  return actions.download(document)
}

const TableIdentity = resolveComponent('TableIdentity')
const RowMenu = resolveComponent('RowMenu')

const columns = computed<TableColumn<DocumentDto>[]>(() => [
  {
    id: 'title',
    header: t('browse.name', 'Name'),
    cell: ({ row }) => h(TableIdentity, {
      title: tr(row.original.title),
      description: tr(row.original.description) || row.original.filename,
      avatar: { icon: documentIconOf(row.original) },
    }),
  },
  {
    id: 'size',
    header: t('browse.size', 'Size'),
    meta: { class: { th: 'text-right', td: 'text-right tabular-nums text-muted' } },
    cell: ({ row }) => row.original.kind === 'file' ? formatDocumentSize(row.original.size, format.locale.value) : '',
  },
  {
    id: 'updatedAt',
    header: t('browse.updated', 'Updated'),
    meta: { class: { td: 'text-muted' } },
    cell: ({ row }) => format.date(row.original.updatedAt),
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, {
      subject: tr(row.original.title),
      items: [[row.original.kind === 'folder'
        ? { label: t('browse.openFolder', 'Open folder'), icon: 'i-lucide-folder-open', onSelect: () => open(row.original) }
        : { label: t('download', 'Download'), icon: 'i-lucide-download', onSelect: () => open(row.original) }]],
    }),
  },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="heading"
      :description="data?.folder ? tr(data.folder.description) || undefined : t('browse.description', 'Handbooks, guides and files shared with you.')"
      :breadcrumb="breadcrumb"
    />

    <UEmpty
      v-if="error"
      :icon="missing ? 'i-lucide-folder-x' : 'i-lucide-circle-alert'"
      :title="missing ? t('browse.missing', 'This folder is not here') : t('browse.loadFailed', 'The documents could not be loaded')"
      :description="missing ? t('browse.missingDescription', 'It was moved or deleted, or it is not shared with you.') : errorMessage(error, '')"
      :actions="missing
        ? [{ label: t('browse.backToAll', 'Back to all documents'), icon: 'i-lucide-arrow-left', color: 'neutral', variant: 'outline', to: folderLink() }]
        : [{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <TableCard
      v-else
      :loading="loading"
    >
      <UTable
        :data="data?.items ?? []"
        :columns="columns"
        :ui="tableUi()"
        data-test="documents-browse"
        @select="(_: Event, row: { original: DocumentDto }) => open(row.original)"
      >
        <template #empty>
          <UEmpty
            variant="naked"
            icon="i-lucide-folder-open"
            :title="folderId ? t('browse.emptyFolder', 'This folder is empty') : t('browse.empty', 'No documents for you yet')"
            :description="folderId ? t('browse.emptyFolderDescription', 'Nothing in it is shared with you yet.') : t('browse.emptyDescription', 'Documents shared with you show up here.')"
            :actions="folderId
              ? [{ label: t('browse.up', 'Back up a folder'), icon: 'i-lucide-arrow-left', color: 'neutral', variant: 'outline', to: upLink }]
              : [{ label: t('browse.toDashboard', 'Back to the dashboard'), icon: 'i-lucide-layout-dashboard', color: 'neutral', variant: 'outline', to: localize(config.dashboard?.pages?.home ?? '/') }]"
          />
        </template>
      </UTable>
    </TableCard>
  </div>
</template>
