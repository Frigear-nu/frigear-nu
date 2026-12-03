<script setup lang="ts">
import type { BreadcrumbItem, TableColumn } from '@nuxt/ui'
import type { AdminDocumentDto } from '../../../types'
import { documentsApi } from '../../utils/api'
import { compareDocuments, documentChain } from '../../utils/tree'
import { documentAccessStatus, documentIconOf, formatDocumentSize } from '../../utils/display'
import { computed, errorMessage, h, navigateTo, ref, resolveComponent, tableUi, useDocumentActions, useDocumentsTranslate, useFetch, useFormat, useLocaleLink, useModuleT, useRoute, useRuntimeConfig } from '#imports'

defineOptions({ name: 'DocumentsAdminPage' })

// The staff page: every folder and file, browsed folder by folder (`?folder=<id>`), with who can see each one. Folders
// open in place, files open their edit form. Uploads and new folders go into the folder on screen.
const t = useModuleT('documents')
const tr = useDocumentsTranslate()
const format = useFormat()
const { localize } = useLocaleLink()
const actions = useDocumentActions()
const route = useRoute()
const basePath = (useRuntimeConfig().public.documents?.pages?.admin as string | undefined) ?? route.path

const { data, status, error, refresh } = await useFetch<AdminDocumentDto[]>(documentsApi.admin.list, { key: 'documents:admin', default: () => [] })
const documents = computed(() => data.value ?? [])
const loading = computed(() => status.value === 'pending' && !documents.value.length)
const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)

const byId = computed(() => new Map(documents.value.map(entry => [entry.id, entry])))
const folderId = computed(() => typeof route.query.folder === 'string' && route.query.folder ? route.query.folder : null)
const folder = computed(() => folderId.value ? byId.value.get(folderId.value) : undefined)
const missing = computed(() => !!folderId.value && !loading.value && folder.value?.kind !== 'folder')
const folderLink = (id?: string | null) => localize(id ? `${basePath}?folder=${encodeURIComponent(id)}` : basePath)

const rows = computed(() => documents.value
  .filter(entry => entry.parentId === folderId.value)
  .sort(compareDocuments(entry => tr(entry.title))))

const above = computed(() => folder.value ? (documentChain(folder.value, byId.value) ?? [folder.value]).slice(1).reverse() : [])
const breadcrumb = computed<BreadcrumbItem[] | undefined>(() => folder.value
  ? [
      { label: t('admin.title', 'Documents'), icon: 'i-lucide-folder-open', to: folderLink() },
      ...above.value.map(entry => ({ label: tr(entry.title), to: folderLink(entry.id) })),
    ]
  : undefined)

const STATUS_COLORS = { public: 'success', inherit: 'neutral', managers: 'warning', restricted: 'info' } as const
const statusLabel = (document: AdminDocumentDto) => {
  const status = documentAccessStatus(document)
  return {
    public: t('access.public', 'Public'),
    inherit: t('access.inherit', 'Same as the folder'),
    managers: t('access.managers', 'Managers only'),
    restricted: t('access.restricted', 'Restricted'),
  }[status]
}

function open(document: AdminDocumentDto) {
  if (document.kind === 'folder') return navigateTo(folderLink(document.id))
  return edit(document)
}

async function edit(document: AdminDocumentDto) {
  if (await actions.edit(document, documents.value)) await refresh()
}

async function create(kind: 'folder' | 'file') {
  if (await actions.create(kind, folder.value?.id ?? null, documents.value)) await refresh()
}

// Files dropped on the list are uploaded into the folder on screen. `dragDepth` counts enter/leave pairs, since the
// pointer crossing a child element fires both; only drags that carry files light the zone up.
const canDrop = computed(() => !error.value && !missing.value)
const dragDepth = ref(0)
const dropping = ref(false)
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')

function onDragEnter(event: DragEvent) {
  if (!canDrop.value || !hasFiles(event)) return
  dragDepth.value++
}

function onDragLeave(event: DragEvent) {
  if (!canDrop.value || !hasFiles(event)) return
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

async function onDrop(event: DragEvent) {
  dragDepth.value = 0
  if (!canDrop.value || dropping.value) return
  // A dropped folder shows up as an item without a file; only plain files are uploaded.
  const files = [...(event.dataTransfer?.items ?? [])]
    .filter(item => item.kind === 'file' && !item.webkitGetAsEntry?.()?.isDirectory)
    .map(item => item.getAsFile())
    .filter((file): file is File => !!file)
  if (!files.length) return
  dropping.value = true
  try {
    if ((await actions.drop(files, folder.value?.id ?? null)).length) await refresh()
  }
  finally {
    dropping.value = false
  }
}

const TableIdentity = resolveComponent('TableIdentity')
const StatusBadge = resolveComponent('StatusBadge')
const RowMenu = resolveComponent('RowMenu')

const columns = computed<TableColumn<AdminDocumentDto>[]>(() => [
  {
    id: 'title',
    header: t('admin.name', 'Name'),
    cell: ({ row }) => h(TableIdentity, {
      title: tr(row.original.title),
      description: row.original.kind === 'file' ? row.original.filename : t('admin.folderCount', 'Contents: {count}', { count: documents.value.filter(entry => entry.parentId === row.original.id).length }),
      avatar: { icon: documentIconOf(row.original) },
    }),
  },
  {
    id: 'access',
    header: t('admin.access', 'Who can see it'),
    cell: ({ row }) => h(StatusBadge, { status: documentAccessStatus(row.original), label: statusLabel(row.original), colors: STATUS_COLORS }),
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
      items: actions.menu(row.original, { documents: () => documents.value, open, onChanged: refresh }),
    }),
  },
])
</script>

<template>
  <div
    class="flex flex-col gap-4"
    data-test="documents-drop-zone"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <PageHeading
      :title="folder ? tr(folder.title) : t('admin.title', 'Documents')"
      :description="folder ? tr(folder.description) || undefined : t('admin.description', 'Files in folders, and who can see each one. A file or folder can follow its folder or narrow it.')"
      :breadcrumb="breadcrumb"
    >
      <template
        v-if="folder"
        #badge
      >
        <StatusBadge
          :status="documentAccessStatus(folder)"
          :label="statusLabel(folder)"
          :colors="STATUS_COLORS"
        />
      </template>
      <template
        v-if="!forbidden && !missing"
        #actions
      >
        <RowMenu
          v-if="folder"
          variant="outline"
          :subject="tr(folder.title)"
          :items="actions.menu(folder, { documents: () => documents, open, onChanged: refresh }).slice(1)"
        />
        <TooltipButton
          color="neutral"
          variant="outline"
          icon="i-lucide-folder-plus"
          :label="t('admin.createFolder', 'Add folder')"
          :tooltip="t('admin.createFolderHint', 'Start a folder here; what goes in it can follow who sees the folder')"
          @click="create('folder')"
        />
        <TooltipButton
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          icon="i-lucide-upload"
          :label="t('admin.upload', 'Upload document')"
          :tooltip="t('admin.uploadHint', 'Add a file here and decide who can download it. You can also drop files on the list.')"
          @click="create('file')"
        />
      </template>
    </PageHeading>

    <UEmpty
      v-if="error"
      :icon="forbidden ? 'i-lucide-lock' : 'i-lucide-circle-alert'"
      :title="forbidden ? t('admin.forbidden', 'You do not have access to documents') : t('admin.loadFailed', 'The documents could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="forbidden ? [] : [{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <UEmpty
      v-else-if="missing"
      icon="i-lucide-folder-x"
      :title="t('browse.missing', 'This folder is not here')"
      :description="t('admin.missingDescription', 'It was moved or deleted.')"
      :actions="[{ label: t('browse.backToAll', 'Back to all documents'), icon: 'i-lucide-arrow-left', color: 'neutral', variant: 'outline', to: folderLink() }]"
    />

    <div
      v-else
      class="relative"
    >
      <TableCard :loading="loading || dropping">
        <UTable
          :data="rows"
          :columns="columns"
          :ui="tableUi()"
          data-test="documents-admin"
          @select="(_: Event, row: { original: AdminDocumentDto }) => open(row.original)"
        >
          <template #empty>
            <UEmpty
              variant="naked"
              icon="i-lucide-folder-open"
              :title="folder ? t('browse.emptyFolder', 'This folder is empty') : t('admin.empty', 'No documents yet')"
              :description="folder ? t('admin.emptyFolderDescription', 'Upload a file into it or drop files here, or add a folder inside it.') : t('admin.emptyDescription', 'Upload a handbook or a guide (or drop files here), or start with a folder for a group of people.')"
              :actions="[{ label: t('admin.upload', 'Upload document'), icon: 'i-lucide-upload', onClick: () => create('file') }]"
            />
          </template>
        </UTable>
      </TableCard>
      <div
        v-if="dragDepth > 0"
        class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary bg-default/90 text-center"
      >
        <UIcon
          name="i-lucide-upload"
          class="size-8 text-primary"
        />
        <p class="font-medium text-highlighted">
          {{ folder ? t('admin.dropInto', 'Drop to upload into {folder}', { folder: tr(folder.title) }) : t('admin.dropTop', 'Drop to upload at the top level') }}
        </p>
        <p class="text-sm text-muted">
          {{ folder ? t('admin.dropIntoHint', 'The files follow who can see the folder.') : t('admin.dropTopHint', 'Only managers see them until you share them.') }}
        </p>
      </div>
    </div>
  </div>
</template>
