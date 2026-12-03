<script setup lang="ts">
import { EmailHeading, EmailLayout, EmailText } from '@frigear-nu/email-templates/components'

defineProps<{ subject: string, greeting: string, message: string }>()
</script>

<template>
  <EmailLayout :preview="subject">
    <ESubject>{{ subject }}</ESubject>
    <EmailHeading>{{ subject }}</EmailHeading>
    <EmailText>{{ greeting }}</EmailText>
    <EmailText>{{ message }}</EmailText>
  </EmailLayout>
</template>
