<script setup lang="ts">
import { adminApi } from '../../utils/api'
import type { AdminSeedRemoveDto, AdminSeedSize, AdminSeedStatusDto, AdminSeedStepDto, AdminSeedStepResultDto } from '../../utils/api'
import { computed, errorMessage, ref, useConfirmDialog, useCopyToClipboard, useErrorToast, useFetch, useModuleT, useState, useToast } from '#imports'

defineOptions({ name: 'AdminDemoDataPage' })

// Settings > Demo data (development and seed-enabled previews only): runs the seed one step per request, in the order
// of `GET /api/admin/seed`, with a progress list. A failed step stops the run; "Resume" runs it again (rows already there
// are skipped) and goes on. Removal goes step by step too, last step first.
const t = useModuleT('admin.seed')
const confirm = useConfirmDialog()
const toast = useToast()
const showError = useErrorToast()
const { copy } = useCopyToClipboard()

// The day the rows are relative to: the day the page was opened, the same for every step (and for a resumed run).
const now = useState('admin-seed-now', () => new Date().toISOString().slice(0, 10))
const seed = ref(1)
const size = ref<AdminSeedSize>('demo')
const options = computed(() => ({ seed: seed.value || 1, size: size.value, now: now.value }))

const { data: status, error, refresh } = await useFetch<AdminSeedStatusDto>(adminApi.seed.status, { query: options })

const sizes = computed(() => [
  { label: t('size.demo', 'Demo (about 60 people)'), value: 'demo' },
  { label: t('size.small', 'Small (about 15 people)'), value: 'small' },
])

type RunState = 'waiting' | 'running' | 'done' | 'failed'
type Progress = { state: RunState, inserted?: number, existing?: number, updated?: number, deleted?: number, error?: string }

const running = ref<'seed' | 'remove' | null>(null)
const progress = ref<Record<string, Progress>>({})
// The step a seed run stopped at, for "Resume".
const failedAt = ref<string | null>(null)
// The derived password, from the answer of the users step: kept in this page only, never stored.
const password = ref<string | null>(null)

const steps = computed<AdminSeedStepDto[]>(() => status.value?.steps ?? [])
const allowed = computed(() => !!status.value?.allowed)
const rows = computed(() => status.value?.rows ?? 0)
const busy = computed(() => running.value !== null)
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

const STATE_ICONS: Record<RunState, string> = {
  waiting: 'i-lucide-circle-dashed',
  running: 'i-lucide-loader-circle',
  done: 'i-lucide-circle-check',
  failed: 'i-lucide-circle-x',
}
const STATE_CLASSES: Record<RunState, string> = {
  waiting: 'text-dimmed',
  running: 'text-primary animate-spin',
  done: 'text-success',
  failed: 'text-error',
}

const stepLabel = (step: AdminSeedStepDto) => step.kind === 'reindex' ? t('steps.reindex', 'Search columns') : step.name
const stateLabel = (state: AdminSeedStepDto['state']) => ({
  done: t('state.done', 'Done'),
  partial: t('state.partial', 'Partial'),
  pending: t('state.pending', 'Not seeded'),
  unknown: '',
})[state]

function stepDetail(step: AdminSeedStepDto): string {
  const run = progress.value[step.name]
  if (run?.state === 'failed') return run.error ?? ''
  // A seed with no tables of its own (auth sets columns on the users' rows).
  if (step.kind === 'module' && !step.tables.length) return t('detail.none', 'No rows of its own: it fills in the rows of the steps before it')
  if (run?.deleted !== undefined) return t('detail.deleted', '{count} rows removed', { count: run.deleted })
  if (run?.updated !== undefined) return t('detail.reindexed', '{count} rows updated', { count: run.updated })
  if (run?.inserted !== undefined) return t('detail.inserted', '{inserted} rows added, {existing} already there', { inserted: run.inserted, existing: run.existing ?? 0 })
  if (step.kind === 'reindex') return t('detail.reindex', 'Fills the search columns the seed left empty')
  return t('detail.rows', '{present} of {planned} rows', { present: step.present, planned: step.planned })
}

/** Runs the steps from `from` on, one request each; stops at the first that fails. */
async function runSeed(from = 0) {
  running.value = 'seed'
  failedAt.value = null
  const list = steps.value
  // A resumed run keeps the steps that went through; a new one starts over.
  if (!from) progress.value = {}
  for (const step of list.slice(from)) progress.value[step.name] = { state: 'waiting' }
  let inserted = 0
  try {
    for (const step of list.slice(from)) {
      progress.value[step.name] = { state: 'running' }
      try {
        const result = await $fetch<AdminSeedStepResultDto>(adminApi.seed.step(step.name), { method: 'POST', body: options.value })
        if (result.password) password.value = result.password
        const added = sum(result.tables.map(table => table.inserted))
        inserted += added
        progress.value[step.name] = result.reindex
          ? { state: 'done', updated: sum(result.reindex.map(table => table.updated)) }
          : { state: 'done', inserted: added, existing: sum(result.tables.map(table => table.existing)) }
      }
      catch (e) {
        progress.value[step.name] = { state: 'failed', error: errorMessage(e, t('failed', 'The step failed.')) }
        failedAt.value = step.name
        showError(e, t('failedTitle', 'Could not seed {step}', { step: stepLabel(step) }))
        return
      }
    }
    toast.add({ title: t('seeded', 'Demo data seeded: {count} rows added', { count: inserted }), color: 'success', icon: 'i-lucide-check' })
  }
  finally {
    running.value = null
    await refresh()
  }
}

function resume() {
  const index = steps.value.findIndex(step => step.name === failedAt.value)
  return runSeed(Math.max(index, 0))
}

async function remove() {
  const ok = await confirm({
    title: t('remove.title', 'Remove demo data?'),
    description: t('remove.description', '{count} rows of demo data are deleted, last step first, with the demo logins. Records people made on demo records (replies, reminders) go too; everything else stays. It cannot be undone, but you can seed again.', { count: rows.value }),
    confirmText: t('remove.action', 'Remove demo data'),
    destructive: true,
  })
  if (!ok) return
  running.value = 'remove'
  failedAt.value = null
  const list = steps.value.filter(step => step.kind === 'module').reverse()
  progress.value = {}
  for (const step of list) progress.value[step.name] = { state: 'waiting' }
  let deleted = 0
  try {
    for (const step of list) {
      progress.value[step.name] = { state: 'running' }
      try {
        const result = await $fetch<AdminSeedRemoveDto>(adminApi.seed.remove, { method: 'DELETE', query: { step: step.name } })
        deleted += result.deleted
        progress.value[step.name] = { state: 'done', deleted: result.deleted }
      }
      catch (e) {
        progress.value[step.name] = { state: 'failed', error: errorMessage(e, t('failed', 'The step failed.')) }
        showError(e, t('remove.failed', 'Could not remove the demo data of {step}', { step: stepLabel(step) }))
        return
      }
    }
    password.value = null
    toast.add({ title: t('remove.done', 'Demo data removed: {count} rows', { count: deleted }), color: 'success', icon: 'i-lucide-check' })
  }
  finally {
    running.value = null
    await refresh()
  }
}

const passwordHint = computed(() => {
  const source = status.value?.password
  if (!source?.configured) return t('password.missing', 'Set FRIGEAR_SEED_PASSWORD, or NUXT_APP_SECRET to derive one. Without either the demo logins cannot be seeded.')
  if (!source.derived) return t('password.own', 'The password in FRIGEAR_SEED_PASSWORD. Ask whoever set up this deployment.')
  if (password.value) return t('password.once', 'Derived from this deployment\'s app secret. It is shown once: copy it now.')
  return t('password.derived', 'Derived from this deployment\'s app secret. It is shown once, after the step that seeds the people; run "Seed demo data" again to see it.')
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="t('title', 'Demo data')"
      :description="t('description', 'Generated example people and records, for development and previews.')"
    />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('loadError', 'Could not read the demo data status.')"
      :description="errorMessage(error, '')"
    />
    <UAlert
      v-else-if="status && !status.allowed"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      :title="t('refused', 'Seeding is not allowed here')"
      :description="status.reason ?? undefined"
    />

    <SectionCard
      :title="t('run.title', 'Generate')"
      :description="t('run.description', 'Fictional people and records on reserved emails and undialable numbers, so nobody can be messaged.')"
    >
      <div class="divide-y divide-default">
        <FormRow
          :label="t('seed.label', 'Seed number')"
          :description="t('seed.hint', 'The same number, size and day give the same data. For another number, remove the current demo data first.')"
        >
          <UInputNumber
            v-model="seed"
            :min="1"
            :disabled="busy"
            class="w-full sm:max-w-40"
          />
        </FormRow>
        <FormRow
          :label="t('size.label', 'Size')"
          :description="t('size.hint', 'Small is enough for a quick look; demo fills the lists.')"
        >
          <USelect
            v-model="size"
            :items="sizes"
            :disabled="busy"
            class="w-full sm:max-w-sm"
          />
        </FormRow>
        <FormRow
          :label="t('rows.label', 'Demo data now')"
          :description="t('rows.hint', 'Rows marked as demo data, over every step.')"
        >
          <p class="text-highlighted text-sm">
            {{ t('rows.count', '{count} rows', { count: rows }) }}
          </p>
        </FormRow>
      </div>
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            :label="t('remove.action', 'Remove demo data')"
            icon="i-lucide-trash-2"
            color="error"
            variant="outline"
            :disabled="!allowed || busy || !rows"
            :loading="running === 'remove'"
            @click="remove"
          />
          <UButton
            v-if="failedAt"
            :label="t('resume', 'Resume from {step}', { step: failedAt })"
            icon="i-lucide-play"
            :disabled="!allowed || busy"
            @click="resume"
          />
          <UButton
            v-else
            :label="t('action', 'Seed demo data')"
            icon="i-lucide-database-zap"
            :disabled="!allowed || busy"
            :loading="running === 'seed'"
            @click="runSeed()"
          />
        </div>
      </template>
    </SectionCard>

    <SectionCard
      :title="t('steps.title', 'Steps')"
      :description="t('steps.description', 'One request per step, in this order. A failed step can be resumed: rows already there are skipped.')"
      flush
    >
      <ul class="divide-y divide-default">
        <li
          v-for="step in steps"
          :key="step.name"
          class="flex items-center gap-3 px-4 py-3"
          :data-step="step.name"
        >
          <UIcon
            :name="STATE_ICONS[progress[step.name]?.state ?? 'waiting']"
            :class="['size-5 shrink-0', progress[step.name] ? STATE_CLASSES[progress[step.name]!.state] : step.state === 'done' && step.present ? 'text-success' : 'text-dimmed']"
          />
          <div class="min-w-0 flex-1">
            <p class="text-highlighted text-sm font-medium">
              {{ stepLabel(step) }}
            </p>
            <p
              class="truncate text-sm"
              :class="progress[step.name]?.state === 'failed' ? 'text-error' : 'text-muted'"
            >
              {{ stepDetail(step) }}
            </p>
          </div>
          <StatusBadge
            v-if="stateLabel(step.state) && (step.planned || step.present)"
            :status="step.state"
            :label="stateLabel(step.state)"
            :colors="{ done: 'success', partial: 'warning', pending: 'neutral' }"
          />
        </li>
      </ul>
    </SectionCard>

    <SectionCard
      :title="t('logins.title', 'Demo logins')"
      :description="t('logins.description', 'Every demo person signs in with the same password.')"
    >
      <div class="divide-y divide-default">
        <FormRow
          v-for="login in status?.logins ?? []"
          :key="login.key"
          :label="login.key"
        >
          <div class="flex items-center gap-2">
            <code class="text-highlighted min-w-0 truncate text-sm">{{ login.email }}</code>
            <UButton
              icon="i-lucide-copy"
              color="neutral"
              variant="ghost"
              size="xs"
              :aria-label="t('copyEmail', 'Copy {email}', { email: login.email })"
              @click="copy(login.email)"
            />
          </div>
        </FormRow>
        <FormRow
          :label="t('password.label', 'Password')"
          :description="passwordHint"
        >
          <div
            v-if="password"
            class="flex items-center gap-2"
          >
            <code class="text-highlighted min-w-0 truncate text-sm">{{ password }}</code>
            <UButton
              :label="t('password.copy', 'Copy password')"
              icon="i-lucide-copy"
              color="neutral"
              variant="outline"
              size="xs"
              @click="copy(password)"
            />
          </div>
          <p
            v-else
            class="text-muted text-sm"
          >
            {{ status?.password.configured ? '••••••••••' : t('password.none', 'Not set') }}
          </p>
        </FormRow>
      </div>
    </SectionCard>
  </div>
</template>
