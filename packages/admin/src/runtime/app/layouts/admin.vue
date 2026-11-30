<script setup lang="ts">
import type { CommandPaletteGroup, NavigationMenuItem } from '@nuxt/ui'
import { computed, resolveComponent, useMenu, useModuleT, useNavLinks, useRuntimeConfig } from '#imports'

defineOptions({ name: 'AdminLayout' })

const t = useModuleT('admin')
const config = useRuntimeConfig().public.admin
// `AccountMenu` (@frigear-nu/account) is resolved by name so a host's own override wins and nothing is required:
// a name that doesn't resolve stays a string. `LanguageSelect` and the rest of the chrome belong to `AppShell`.
const AccountMenu = resolveComponent('AccountMenu')
const optional = (component: unknown) => typeof component === 'string' ? undefined : component

const home = config?.dashboard ?? config?.base ?? '/admin'

// `settings.backTo`: a path or absolute URL, `false` hides the link. An empty env override also hides it. Unset, it
// leads to the dashboard hub when there is one (where signed-in users work), and says so; else to the site.
const hub = (useRuntimeConfig().public as { dashboard?: { pages?: { home?: string } } }).dashboard?.pages?.home
const toHub = !!hub && config?.backToDefault === true && config?.backTo === '/'
const backTo = config?.backTo === false || config?.backTo === ''
  ? undefined
  : {
      to: toHub ? hub : config?.backTo ?? '/',
      label: toHub ? t('backToDashboard', 'Back to your dashboard') : t('backToSite', 'Back to the site'),
    }

// One read of every group (`admin.nav`, `admin.nav.overview`, `admin.nav.settings`); each item carries its group.
const { data: items } = await useMenu('admin.nav.*')
type GroupName = 'overview' | 'manage' | 'settings'
const groupOf = (group?: string): GroupName => group === 'nav.overview' ? 'overview' : group === 'nav.settings' ? 'settings' : 'manage'
const byGroup = (name: GroupName) => (items.value ?? []).filter(item => groupOf(item.group) === name)

// The dashboard lives at the base itself, so it only matches exactly (ignoring a locale prefix).
const navOptions = { exact: [home] }
const overview = useNavLinks(() => byGroup('overview'), navOptions)
const manage = useNavLinks(() => byGroup('manage'), navOptions)
const settings = useNavLinks(() => byGroup('settings'), navOptions)

const groups = computed(() => [
  { id: 'overview', label: undefined, links: overview.value },
  { id: 'manage', label: t('nav.groups.manage', 'Manage'), links: manage.value },
  { id: 'settings', label: t('nav.groups.settings', 'Settings'), links: settings.value },
].filter(group => group.links.length))

// Overview needs no heading: it holds the dashboard only.
const navigation = computed<NavigationMenuItem[][]>(() => groups.value.map(group => group.label
  ? [{ type: 'label', label: group.label }, ...group.links]
  : group.links))

// ⌘K palette over the same entries as the sidebar, one group per nav group.
const searchGroups = computed<CommandPaletteGroup[]>(() => groups.value.map(group => ({
  id: `admin-nav-${group.id}`,
  label: group.label ?? t('search.goTo', 'Go to'),
  items: group.links.map(({ label, icon, to }) => ({ id: String(to ?? label), label, icon, to })),
})))
</script>

<template>
  <!-- The dashboard chrome (brand, sidebar, eyebrow navbar, language select) is the shared `AppShell`; this layout only
       feeds it the admin menus and the account menu, which sits in two places: in the sidebar footer (avatar and name,
       just the avatar when collapsed) and in the top bar next to the language select, on every screen width, so it is
       reachable on narrow screens without opening the sidebar. Paths are passed raw: the shell localises them. -->
  <AppShell
    id="admin"
    :title="t('title', 'Administration')"
    :home="home"
    :navigation="navigation"
    :nav-label="t('nav.label', 'Admin navigation')"
    :search-groups="searchGroups"
    :back-to="backTo"
  >
    <template #sidebar-footer="{ collapsed }">
      <component
        :is="optional(AccountMenu)"
        v-if="optional(AccountMenu)"
        block
        :collapsed="collapsed"
      />
    </template>

    <template #navbar-actions>
      <component
        :is="optional(AccountMenu)"
        v-if="optional(AccountMenu)"
      />
    </template>

    <slot />
  </AppShell>
</template>
