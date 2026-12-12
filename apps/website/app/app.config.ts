export default defineAppConfig({
  seo: {
    socialPreview: { background: '#faf5ff', foreground: '#211431', accent: '#65299a' },
  },
  users: {
    authLogo: {
      light: '/images/branding/logos/full/frigear-logo-purple-512-275.png',
      dark: '/images/branding/logos/full/frigear-logo-white-2834-1479.png',
    },
  },
  header: {
    // Appearance lives in the account menu; signed-out visitors still have the toggle in the footer.
    colorMode: false,
  },
  frigearUi: {
    // The app's one time zone: `useFormat()` renders dates in it on the server and the client alike, so hydration
    // never disagrees, and shift times are entered, shown and emailed in it.
    timeZone: 'Europe/Copenhagen',
    // The country preselected in phone number inputs (`PhoneInput`): profile, admin users.
    phoneCountry: 'DK',
    // The components the page editor (`ContentEditor`, e.g. the project page body) offers, keyed by their Markdown name.
    // Pages render them through `<MDC>`: ours in app/components/content, and Nuxt UI's prose components. Anything not
    // listed still round-trips in the editor, as a plain card.
    contentComponents: {
      'content-collapsible': {
        label: { en: 'Read more', da: 'Læs mere' },
        description: { en: 'A full-width button that reveals the content.', da: 'En knap i fuld bredde, der viser indholdet.' },
        icon: 'i-lucide-chevrons-up-down',
        props: [
          { name: 'label', label: { en: 'Button text', da: 'Knaptekst' }, required: true, default: 'Read more' },
          { name: 'icon', type: 'icon', label: { en: 'Icon', da: 'Ikon' }, default: 'i-lucide-info' },
          { name: 'default-open', type: 'boolean', label: { en: 'Open from the start', da: 'Åben fra start' }, default: false },
        ],
        snippet: '::content-collapsible{label="Read more"}\nText shown when opened.\n::',
      },
      'perk-list': {
        label: { en: 'Perk cards', da: 'Fordelskort' },
        description: { en: 'A bullet list shown as a grid of cards.', da: 'En punktliste vist som et gitter af kort.' },
        icon: 'i-lucide-layout-grid',
        props: [
          { name: 'wide', type: 'boolean', label: { en: 'Full width', da: 'Fuld bredde' }, description: { en: 'Fill the width of the page instead of a narrow, centred column.', da: 'Fyld sidens bredde i stedet for en smal, centreret kolonne.' }, default: false },
        ],
        snippet: '::perk-list\n- First perk\n- Second perk\n::',
      },
      'responsive-image': {
        label: { en: 'Responsive image', da: 'Responsivt billede' },
        description: { en: 'One image for desktop and a differently cropped one for mobile.', da: 'Et billede til computer og et andet beskåret til mobil.' },
        icon: 'i-lucide-image',
        slot: false,
        props: [
          { name: 'desktop', label: { en: 'Desktop image URL', da: 'Billed-URL til computer' }, required: true },
          { name: 'mobile', label: { en: 'Mobile image URL', da: 'Billed-URL til mobil' }, required: true },
          { name: 'alt', label: { en: 'Description', da: 'Beskrivelse' }, required: true },
          { name: 'desktop-width', type: 'number', label: { en: 'Desktop width', da: 'Bredde (computer)' }, default: 1200 },
          { name: 'desktop-height', type: 'number', label: { en: 'Desktop height', da: 'Højde (computer)' }, default: 400 },
          { name: 'mobile-width', type: 'number', label: { en: 'Mobile width', da: 'Bredde (mobil)' }, default: 640 },
          { name: 'mobile-height', type: 'number', label: { en: 'Mobile height', da: 'Højde (mobil)' }, default: 400 },
        ],
        snippet: '::responsive-image{desktop="" mobile="" alt=""}\n::',
      },
      'hero-image-carousel': {
        label: { en: 'Image carousel', da: 'Billedkarrusel' },
        icon: 'i-lucide-gallery-horizontal',
        slot: false,
        props: [
          { name: 'images', type: 'json', label: { en: 'Images', da: 'Billeder' }, description: { en: 'A list like [{"src": "/a.jpg", "alt": "…"}]', da: 'En liste som [{"src": "/a.jpg", "alt": "…"}]' }, required: true },
          { name: 'autoplay', type: 'boolean', label: { en: 'Play automatically', da: 'Afspil automatisk' }, default: true },
          { name: 'autoplay-delay', type: 'number', label: { en: 'Delay (ms)', da: 'Forsinkelse (ms)' }, default: 3200 },
          { name: 'show-arrows', type: 'boolean', label: { en: 'Arrows', da: 'Pile' }, default: false },
          { name: 'show-dots', type: 'boolean', label: { en: 'Dots', da: 'Prikker' }, default: true },
          { name: 'aria-label', label: { en: 'Label for screen readers', da: 'Etiket til skærmlæsere' } },
        ],
        snippet: `::hero-image-carousel{:images='[{"src":"","alt":""}]'}\n::`,
      },
      'page-faq-section': {
        label: { en: 'FAQ section', da: 'FAQ-sektion' },
        description: { en: 'The help-center questions of a page (appConfig.pageFaqs).', da: 'Hjælpecentrets spørgsmål til en side (appConfig.pageFaqs).' },
        icon: 'i-lucide-message-circle-question-mark',
        props: [
          { name: 'page', type: 'select', label: { en: 'Page', da: 'Side' }, options: ['board', 'funding'], required: true },
          { name: 'icon', type: 'icon', label: { en: 'Icon', da: 'Ikon' } },
          { name: 'id', label: { en: 'Anchor', da: 'Anker' } },
          { name: 'card', type: 'boolean', label: { en: 'In a card', da: 'I et kort' }, default: false },
        ],
        snippet: '::page-faq-section{page="board"}\n#title\nQuestions\n::',
      },
      'membership-pricing': {
        label: { en: 'Membership plans', da: 'Medlemskaber' },
        icon: 'i-lucide-badge-dollar-sign',
        slot: false,
      },
      'social-links': {
        label: { en: 'Social links', da: 'Sociale links' },
        icon: 'i-lucide-share-2',
        inline: true,
      },
      'callout': {
        label: { en: 'Callout', da: 'Fremhævet boks' },
        icon: 'i-lucide-megaphone',
        props: [
          { name: 'icon', type: 'icon', label: { en: 'Icon', da: 'Ikon' } },
          { name: 'color', type: 'select', label: { en: 'Colour', da: 'Farve' }, options: ['primary', 'secondary', 'success', 'info', 'warning', 'error', 'neutral'] },
          { name: 'to', label: { en: 'Link', da: 'Link' } },
        ],
        snippet: '::callout{icon="i-lucide-info"}\nSomething worth knowing.\n::',
      },
      'note': { label: { en: 'Note', da: 'Note' }, icon: 'i-lucide-info', snippet: '::note\nA note.\n::' },
      'tip': { label: { en: 'Tip', da: 'Tip' }, icon: 'i-lucide-lightbulb', snippet: '::tip\nA tip.\n::' },
      'warning': { label: { en: 'Warning', da: 'Advarsel' }, icon: 'i-lucide-triangle-alert', snippet: '::warning\nWatch out.\n::' },
      'card': {
        label: { en: 'Card', da: 'Kort' },
        icon: 'i-lucide-square',
        props: [
          { name: 'title', label: { en: 'Title', da: 'Titel' } },
          { name: 'icon', type: 'icon', label: { en: 'Icon', da: 'Ikon' } },
          { name: 'to', label: { en: 'Link', da: 'Link' } },
        ],
        snippet: '::card{title="Title"}\nCard text.\n::',
      },
      'icon': {
        label: { en: 'Icon', da: 'Ikon' },
        icon: 'i-lucide-smile',
        inline: true,
        props: [{ name: 'name', type: 'icon', label: { en: 'Icon name', da: 'Ikonnavn' }, required: true, default: 'i-lucide-star' }],
      },
    },
  },
  // The help-center categories (slugs) whose FAQ cards a page shows (`::page-faq-section{page="board"}`). Staff write
  // them at /admin/help-center/faq as public categories shown as question cards (`cards`: a card per question, with
  // `::faq-details` and `::faq-link` blocks in the text); until one exists, the page leaves its FAQ section out. The
  // contact cards under the /funding application section are the `funding-contact` category (`::faq-grid` in
  // content/*/pages/funding.md).
  pageFaqs: {
    board: ['board'],
    funding: ['funding'],
  },
  socials: {
    instagram: 'https://instagram.com/frigear.nu',
    facebook: 'https://facebook.com/frigear.nu',
    linkedin: 'https://www.linkedin.com/company/frigear',
    youtube: 'https://www.youtube.com/@frigear',
    tiktok: 'https://www.tiktok.com/@frigear.nu',
  },
  github: {
    url: 'https://github.com/Frigear-nu/nuxt-frigear-nu/',
  },
  ui: {
    section: {
      container: 'w-full max-w-(--ui-container) mx-auto px-0 sm:px-3 lg:px-6 flex flex-col lg:grid py-8 sm:py-16 lg:py-24 gap-6 sm:gap-12',
    },
    pageHero: {
      slots: {
        title: 'text-4xl sm:text-7xl text-pretty tracking-tight font-bold text-highlighted',
        container: 'w-full max-w-(--ui-container) mx-auto px-2 sm:px-4 lg:px-6 flex flex-col lg:grid py-12 sm:py-16 lg:py-24 gap-12 sm:gap-y-10',
      },
    },
    colors: {
      primary: 'violet',
      secondary: 'indigo',
      tertiary: 'amber',
      info: 'teal',
      neutral: 'slate',
      success: 'green',
      warning: 'amber',
      error: 'red',
    },
    collapsible: {
      slots: {
        root: '',
        content: 'data-[state=open]:animate-[collapsible-down_300ms_ease-in-out] data-[state=closed]:animate-[collapsible-up_400ms_ease-in-out] overflow-hidden',
      },
    },
  },
})
