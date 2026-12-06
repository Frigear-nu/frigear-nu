<script setup lang="ts">
import type { FormAdminDto, FormDefinition, FormStatus, FormType } from '../../../types'
import { formDefinitionSchema, formsApi, translate } from '../../utils'
import type { FieldPosition } from '../../utils'
import { describeIssuePath } from '../../utils/builder'
import { useFormsLocale } from '../composables/useForms'
import { useFormBuilderLabels } from '../composables/useFormBuilderLabels'
import { $fetch, computed, errorMessage, navigateTo, nextTick, reactive, ref, toRaw, useAction, useTemplateRef, useFetch, useFormActions, useFormsPaths, useModuleT, useConfirmDialog, useQueryTab, useRoute, watch } from '#imports'

const t = useModuleT('forms')
const route = useRoute()
const paths = useFormsPaths()
const actions = useFormActions()
const { busy: saving, run } = useAction()
const id = computed(() => String(route.params.id))
const { data: form, error, refresh } = await useFetch<FormAdminDto>(() => formsApi.admin.form(id.value), {
  key: `forms:admin:form:${id.value}`,
})
// Managed in nuxt.config: slug, name, type, status and definition are read-only (the server answers 409); duplicate to edit.
const managed = computed(() => !!form.value?.managed)
const template = computed(() => form.value?.type === 'template')
const notFound = computed(() => error.value?.statusCode === 404)
const forbidden = computed(() => [401, 403].includes(error.value?.statusCode ?? 0))

const draft = reactive({
  name: form.value?.name ?? '',
  slug: form.value?.slug ?? '',
  type: (form.value?.type ?? 'form') as FormType,
  status: (form.value?.status ?? 'draft') as FormStatus,
})
// The builder and the JSON editor both work on `definition`; the JSON text is only (re)generated when
// its tab opens, so typing is never reformatted underneath the cursor.
const definition = ref<FormDefinition>(structuredClone(toRaw(form.value?.definition ?? { mode: 'single', storage: 'db', steps: [] })))
// The tab is in `?tab=` (a query-only change keeps the page and its draft mounted), so Back and links restore it.
const tab = useQueryTab(['builder', 'settings', 'access', 'json'] as const)
const json = ref('')
const jsonError = ref<string>()

watch(tab, (next) => {
  if (next === 'json') {
    json.value = JSON.stringify(definition.value, null, 2)
    jsonError.value = undefined
  }
}, { immediate: true })

function onJson(text: string) {
  json.value = text
  try {
    const result = formDefinitionSchema.safeParse(JSON.parse(text))
    jsonError.value = undefined
    // Invalid-but-parseable JSON is still kept so the issues below name what is wrong.
    definition.value = (result.success ? result.data : JSON.parse(text)) as FormDefinition
  }
  catch {
    jsonError.value = t('admin.invalidJson', 'The JSON is not valid.')
  }
}

/** One problem of the definition: where it is in words, what is wrong, and the field to open for it. */
type Issue = { where?: string, message: string, at?: FieldPosition }

const locale = useFormsLocale()
const { summary } = useFormBuilderLabels()

const checked = computed(() => {
  if (jsonError.value) return { definition: undefined, issues: [{ message: jsonError.value }] as Issue[] }
  const result = formDefinitionSchema.safeParse(definition.value)
  if (result.success) return { definition: result.data as FormDefinition, issues: [] as Issue[] }
  return {
    definition: undefined,
    issues: result.error.issues.map((issue): Issue => {
      const location = describeIssuePath(definition.value, issue.path)
      const step = location.step === undefined ? undefined : definition.value.steps[location.step]
      const where = [
        step && definition.value.mode === 'stepped' ? `${location.step! + 1}. ${translate(step.title, locale.value) || step.id}` : undefined,
        location.field && summary(location.field),
        location.child && summary(location.child),
        // What is left of the path is only worth showing when it is not on a field (settings, delivery).
        !location.field && location.rest.length ? location.rest.join('.') : undefined,
      ].filter(Boolean).join(' › ')
      const emptyGroup = issue.code === 'too_small' && location.rest.join('.') === 'repeat.fields'
      return {
        where: where || undefined,
        message: emptyGroup ? t('admin.issueEmptyGroup', 'Add at least one field to each row.') : issue.message,
        at: location.at,
      }
    }),
  }
})
// Rows of the fields with a problem, as the builder takes them.
const invalidFields = computed(() => [...new Set(checked.value.issues.flatMap(issue => issue.at ? [`${issue.at.step}:${issue.at.index}`] : []))])

const builder = useTemplateRef<{ focusField: (at: FieldPosition) => void }>('builder')

async function openIssue(at: FieldPosition) {
  tab.value = 'builder'
  await nextTick()
  builder.value?.focusField(at)
}

// The builder, settings, access and JSON tabs edit one unsaved draft, so they are state tabs of one page, not routes.
const tabs = computed(() => [
  { value: 'builder', label: t('admin.builder', 'Builder'), icon: 'i-lucide-layout-list' },
  { value: 'settings', label: t('admin.settings', 'Delivery & storage'), icon: 'i-lucide-settings' },
  { value: 'access', label: t('admin.access', 'Access'), icon: 'i-lucide-lock' },
  { value: 'json', label: t('admin.json', 'JSON'), icon: 'i-lucide-braces' },
])

const previewKey = ref(0)
const statuses: FormStatus[] = ['draft', 'published', 'archived']
const types = computed(() => [
  { value: 'form', label: t('admin.typeForm', 'Form') },
  { value: 'template', label: t('admin.template', 'Template') },
])
// "Use template" on a template, "Duplicate form" on a form: both make an editable form.
const cloneAction = computed(() => template.value
  ? { label: t('admin.useTemplate', 'Use template'), icon: 'i-lucide-file-plus' }
  : { label: t('admin.clone', 'Duplicate form'), icon: 'i-lucide-copy' })

const confirm = useConfirmDialog()

async function save() {
  if (!checked.value.definition) return
  // A template is never public: turning a live form into one takes its page, embeds and submit offline at once.
  if (form.value?.type === 'form' && draft.type === 'template' && form.value.status === 'published') {
    const confirmed = await confirm({
      title: t('admin.toTemplateTitle', 'Make {name} a template?', { name: form.value.name }),
      description: t('admin.toTemplateBody', 'Its public page, embeds and submit stop working right away, and other modules can no longer pick it. Save as template makes a copy instead and keeps this form live.'),
      confirmText: t('admin.toTemplate', 'Make template'),
      destructive: true,
    })
    if (!confirmed) return
  }
  await run(async () => {
    await $fetch(formsApi.admin.form(id.value), { method: 'PATCH', body: { ...draft, definition: checked.value.definition } })
    await refresh()
    previewKey.value++
  }, { success: t('admin.saved', 'Saved.') })
}

const listPath = paths('admin')
const menu = computed(() => form.value
  ? actions.menu({ ...form.value, storage: form.value.definition.storage }, { open: false, onRemoved: () => navigateTo(listPath) })
  : [])
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-if="form">
      <PageHeading
        :breadcrumb="[{ label: t('admin.title', 'Forms'), to: listPath }, { label: form.name }]"
        :title="form.name"
      >
        <template #title>
          {{ form.name }} <span class="text-muted text-base font-normal">v{{ form.version }}</span>
        </template>
        <template #badge>
          <!-- A template's status means nothing to the public; only Archived is worth showing. -->
          <StatusBadge
            v-if="!template || form.status === 'archived'"
            :status="form.status"
            :label="t(`status.${form.status}`, form.status)"
            :colors="{ archived: 'warning' }"
          />
          <UBadge
            v-if="template"
            color="info"
            variant="subtle"
            icon="i-lucide-layout-template"
            :label="t('admin.template', 'Template')"
          />
        </template>
        <template #actions>
          <TooltipButton
            v-if="!managed"
            :loading="saving"
            :disabled="!checked.definition"
            :kbds="['meta', 'enter']"
            :label="t('admin.save', 'Save form')"
            @click="save"
          />
          <RowMenu
            :items="menu"
            :subject="form.name"
            variant="outline"
          />
        </template>
      </PageHeading>

      <UAlert
        v-if="managed"
        color="neutral"
        variant="subtle"
        icon="i-lucide-file-cog"
        :title="t('admin.managedTitle', 'Managed in nuxt.config')"
        :description="t('admin.managedDescription', 'Its name, slug, type, status and definition come from the app configuration and cannot be changed here. Duplicate it to get a copy you can edit; access tokens and the password can still be managed below.')"
        :actions="[{ ...cloneAction, color: 'neutral', variant: 'outline', onClick: () => actions.clone(form!) }]"
      />
      <UAlert
        v-else-if="template"
        color="info"
        variant="subtle"
        icon="i-lucide-layout-template"
        :title="t('admin.templateTitle', 'This is a template')"
        :description="t('admin.templateDescription', 'It has no public page and cannot be submitted; try it in the preview. Use it to create a form with this definition.')"
        :actions="[{ ...cloneAction, color: 'neutral', variant: 'outline', onClick: () => actions.clone(form!) }]"
      />

      <SectionCard :title="t('admin.details', 'Details')">
        <!-- Each control gets `disabled` itself: Nuxt UI's selects open on pointer events and ignore a disabled fieldset.
             A template has no status field: it is never public, and Use template always makes a draft. -->
        <div
          class="grid gap-4 sm:grid-cols-2"
          :class="draft.type === 'template' ? 'lg:grid-cols-3' : 'lg:grid-cols-4'"
        >
          <UFormField :label="t('admin.name', 'Name')">
            <UInput
              v-model="draft.name"
              :disabled="managed"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.slug', 'Slug')">
            <UInput
              v-model="draft.slug"
              :disabled="managed"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.type', 'Type')">
            <USelect
              v-model="draft.type"
              :items="types"
              :disabled="managed"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="draft.type !== 'template'"
            :label="t('admin.status', 'Status')"
          >
            <USelect
              v-model="draft.status"
              :items="statuses.map(value => ({ value, label: t(`status.${value}`, value) }))"
              :disabled="managed"
              class="w-full"
            />
          </UFormField>
        </div>
      </SectionCard>

      <PageTabs
        v-model="tab"
        :items="tabs"
      />

      <!-- Above the tab content, so a problem is seen before Save is tried; each one opens its field. -->
      <UAlert
        v-if="checked.issues.length"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="t('admin.invalidDefinition', 'The form cannot be saved yet')"
      >
        <template #description>
          <ul class="space-y-1">
            <li
              v-for="(issue, index) in checked.issues"
              :key="index"
              class="flex flex-wrap items-baseline gap-x-1"
            >
              <UButton
                v-if="issue.at"
                variant="link"
                color="error"
                class="p-0 text-start font-medium underline underline-offset-2"
                :label="`${issue.where}:`"
                @click="openIssue(issue.at)"
              />
              <span
                v-else-if="issue.where"
                class="font-medium"
              >{{ issue.where }}:</span>
              <span>{{ issue.message }}</span>
            </li>
          </ul>
        </template>
      </UAlert>

      <!-- The builder has its own chrome (canvas and settings panel), so it is not framed again; settings and
           access render their own `SectionCard`s, one per topic. -->
      <!-- A managed form shows its definition read-only: `disabled` covers the Nuxt UI controls, the fieldset the plain
           buttons (add, move, delete). -->
      <fieldset
        v-if="tab === 'builder'"
        :disabled="managed"
        class="contents"
      >
        <FormBuilder
          ref="builder"
          v-model="definition"
          :form-id="form.id"
          :disabled="managed"
          :invalid="invalidFields"
        >
          <template #preview>
            <FormPreview
              :slug="draft.slug"
              :name="draft.name"
              :definition="checked.definition"
              :content-key="previewKey"
            />
          </template>
        </FormBuilder>
      </fieldset>

      <fieldset
        v-else-if="tab === 'settings'"
        :disabled="managed"
        class="contents"
      >
        <FormBuilderSettings
          v-model="definition"
          :disabled="managed"
        />
      </fieldset>

      <FormBuilderAccess
        v-else-if="tab === 'access'"
        v-model="definition"
        :form-id="form.id"
        :slug="form.slug"
        :read-only="managed"
      />

      <SectionCard
        v-else-if="tab === 'json'"
        :title="t('admin.definition', 'Definition (JSON)')"
      >
        <UTextarea
          :model-value="json"
          :rows="30"
          :readonly="managed"
          class="w-full font-mono text-xs"
          @update:model-value="onJson(String($event))"
        />
      </SectionCard>
    </template>

    <UEmpty
      v-else-if="notFound"
      icon="i-lucide-clipboard-x"
      :title="t('admin.notFound', 'This form does not exist.')"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-arrow-left"
          :to="listPath"
          :label="t('admin.allForms', 'All forms')"
        />
      </template>
    </UEmpty>

    <UEmpty
      v-else-if="forbidden"
      icon="i-lucide-lock"
      :title="t('admin.forbidden', 'You are not allowed to manage forms.')"
    />

    <UEmpty
      v-else
      icon="i-lucide-circle-alert"
      :title="t('admin.formLoadFailed', 'The form could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
  </div>
</template>
