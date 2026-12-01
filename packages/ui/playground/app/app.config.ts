export default defineAppConfig({
  frigearUi: {
    // Components `ContentEditor` offers on /content-editor. Neutral examples; a real app registers its own.
    contentComponents: {
      'callout': {
        label: 'Callout',
        icon: 'i-lucide-megaphone',
        props: [
          { name: 'icon', type: 'icon', label: 'Icon' },
          { name: 'color', type: 'select', label: 'Colour', options: ['primary', 'neutral', 'warning'] },
          { name: 'open', type: 'boolean', label: 'Open' },
          { name: 'count', type: 'number', label: 'Count' },
        ],
        snippet: '::callout{icon="i-lucide-info"}\nSomething worth knowing.\n::',
      },
      'icon': { label: 'Icon', icon: 'i-lucide-smile', inline: true, props: [{ name: 'name', type: 'icon', required: true, default: 'i-lucide-star' }] },
    },
  },
})
