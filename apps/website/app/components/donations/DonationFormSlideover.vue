<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { translate } from '@frigear-nu/ui/translated'
import { z } from 'zod'
import { donationAmountOre, donationInput, donationsApi } from '#shared/donations'
import type { AdminDonation, DonationOperation } from '#shared/donations'

const props = defineProps<{ donation?: AdminDonation, operations: DonationOperation[] }>()
const emit = defineEmits<{ close: [saved: AdminDonation | false] }>()

const t = useModuleT('donationsAdmin')
const format = useFormat()
const { run, busy } = useAction()
const fields = donationInput.pick({ recipientName: true, donatedOn: true, public: true })
const formSchema = fields.extend({
  recipientUrl: z.literal('').or(donationInput.shape.recipientUrl.unwrap()),
  recipientLogoUrl: z.literal('').or(donationInput.shape.recipientLogoUrl.unwrap()),
  amountDkk: z.string().refine(value => donationAmountOre(value) !== undefined, t('invalidAmount', 'Enter a positive amount with up to two decimals.')),
  operationId: z.string(),
  note: z.string().max(2000),
})

type State = z.output<typeof formSchema>
const state = reactive<State>({
  recipientName: props.donation?.recipientName ?? '',
  recipientUrl: props.donation?.recipientUrl ?? '',
  recipientLogoUrl: props.donation?.recipientLogoUrl ?? '',
  amountDkk: props.donation ? String(props.donation.amountOre / 100) : '',
  donatedOn: props.donation?.donatedOn ?? '',
  operationId: props.donation?.operation?.id ?? '',
  note: props.donation?.note ?? '',
  public: props.donation?.public ?? false,
})
const operationOptions = computed(() => [
  { label: t('noOperation', 'No operation'), value: '' },
  ...props.operations.map(operation => ({ label: translate(operation.name, format.locale.value), value: operation.id })),
])

async function save({ data }: FormSubmitEvent<State>) {
  const { amountDkk, recipientUrl, recipientLogoUrl, operationId, note, ...fields } = data
  const body = {
    ...fields,
    amountOre: donationAmountOre(amountDkk),
    recipientUrl: recipientUrl || null,
    recipientLogoUrl: recipientLogoUrl || null,
    operationId: operationId || null,
    note: note.trim() || null,
  }
  const saved = await run(
    () => props.donation
      ? $fetch<AdminDonation>(donationsApi.record(props.donation.id), { method: 'PATCH', body })
      : $fetch<AdminDonation>(donationsApi.admin, { method: 'POST', body }),
    {
      success: t('saved', 'Saved the donation to {name}', { name: data.recipientName }),
      error: t('saveError', 'Could not save the donation'),
    },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="donation-form"
    :title="donation ? t('edit', 'Edit donation') : t('add', 'Add donation')"
    :submit-label="donation ? t('save', 'Save donation') : t('add', 'Add donation')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="donation-form"
      :schema="formSchema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        name="recipientName"
        :label="t('recipient', 'Recipient organisation')"
        required
      >
        <UInput
          v-model="state.recipientName"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="recipientUrl"
        :label="t('website', 'Recipient website')"
      >
        <UInput
          v-model="state.recipientUrl"
          type="url"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="recipientLogoUrl"
        :label="t('logo', 'Recipient logo URL')"
      >
        <UInput
          v-model="state.recipientLogoUrl"
          type="url"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="amountDkk"
        :label="t('amountDkk', 'Amount (DKK)')"
        required
      >
        <UInput
          v-model="state.amountDkk"
          inputmode="decimal"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="donatedOn"
        :label="t('date', 'Donation date')"
        required
      >
        <UInput
          v-model="state.donatedOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="operationId"
        :label="t('operation', 'Operation')"
      >
        <USelectMenu
          v-model="state.operationId"
          :items="operationOptions"
          value-key="value"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('note', 'Staff note')"
        :description="t('noteHint', 'Only staff can see this note.')"
      >
        <UTextarea
          v-model="state.note"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="public"
        :description="t('publicHint', 'Include this donation in the public totals and recipient list.')"
      >
        <USwitch
          v-model="state.public"
          :label="t('public', 'Public')"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
