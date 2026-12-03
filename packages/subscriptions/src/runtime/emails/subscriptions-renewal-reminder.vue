<script setup lang="ts">
import { EmailButton, EmailHeading, EmailLayout, EmailLinkFallback, EmailText } from '@frigear-nu/email-templates/components'

defineProps<{ subject: string, greeting: string, message: string, url: string, actionLabel: string }>()
</script>

<template>
  <EmailLayout :preview="subject">
    <ESubject>{{ subject }}</ESubject>
    <EmailHeading>{{ subject }}</EmailHeading>
    <EmailText>{{ greeting }}</EmailText>
    <EmailText>{{ message }}</EmailText>
    <EmailButton :href="url">
      {{ actionLabel }}
    </EmailButton>
    <EmailLinkFallback :href="url" />
  </EmailLayout>
</template>
