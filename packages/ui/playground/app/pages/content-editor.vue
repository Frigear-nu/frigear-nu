<script setup lang="ts">
// `ContentEditor` with a fake upload (a data URL after a short wait) and the Markdown it writes.
const markdown = ref('## Hello\n\nSome **text** with :icon{name="i-lucide-star"} inline.\n\n::callout{icon="i-lucide-info" .rounded}\nA callout with *slot* content.\n\n:::nested{a="b"}\nInner\n:::\n::\n\n::unknown-thing{x=\'1\'}\n::\n')
const uploading = ref(false)

async function upload(file: File) {
  await new Promise(resolve => setTimeout(resolve, 800))
  const src = await new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
  return { src, alt: file.name }
}
</script>

<template>
  <UContainer class="flex flex-col gap-6 py-10">
    <ContentEditor
      v-model="markdown"
      v-model:uploading="uploading"
      :upload="upload"
    />
    <pre
      id="markdown"
      class="whitespace-pre-wrap rounded-md border border-default p-3 text-xs"
    >{{ markdown }}</pre>
  </UContainer>
</template>
