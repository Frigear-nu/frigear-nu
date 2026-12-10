import { defineAdminSearch } from '../../../../../src/runtime/app/utils/defineAdminSearch'

// A file of `registerAdminSearch`: a function (it runs in the layout's setup), adding to an existing group, a group of
// its own that searches as you type, and a group without a heading placed first.
export default defineAdminSearch(() => [
  { group: 'actions', items: [{ label: 'Definer action', icon: 'i-lucide-zap', onSelect: () => {} }] },
  { id: 'records', label: 'Records', search: async (query: string) => [{ label: `Found ${query}` }] },
  { id: 'top', order: 0, items: ({ t }) => [{ label: t('missing.key', 'Top item'), to: '/admin/things' }] },
])
