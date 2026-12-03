// The neutral fallback content of the help center seed: generic help texts, written in each language (never
// translated by a machine), that name no organisation, venue or place. An app replaces them with `modules.help` in its
// seed config. Articles are listed so the first three of each category (the `small` size) still show a draft, an
// article for signed-in users and one for a role.

type Text = Record<string, string>

export type NeutralHelpArticle = {
  key: string
  title: Text
  body: Text
  icon?: string
  links?: Array<{ label: string, to: string, icon?: string }>
  status?: 'published' | 'draft'
  /** `'signed-in'` or `'staff'` (the `staffRole` setting); unset inherits the category. */
  access?: 'signed-in' | 'staff'
}

export type NeutralHelpCategory = {
  key: string
  kind: 'help' | 'faq'
  name: Text
  description?: Text
  display: 'list' | 'accordion' | 'cards'
  icon?: string
  parent?: string
  access: 'public' | 'signed-in' | 'staff'
  articles: NeutralHelpArticle[]
}

export const NEUTRAL_HELP_CATEGORIES: readonly NeutralHelpCategory[] = [
  {
    key: 'getting-started',
    kind: 'help',
    name: { da: 'Kom godt i gang', en: 'Getting started' },
    description: { da: 'Det første, du skal vide.', en: 'The first things to know.' },
    display: 'list',
    icon: 'i-lucide-rocket',
    access: 'public',
    articles: [
      {
        key: 'create-an-account',
        title: { da: 'Opret en konto', en: 'Create an account' },
        body: {
          da: 'Vælg **Opret konto**, skriv dit navn og din e-mail, og vælg en adgangskode.\n\nVi sender dig en e-mail, så du kan bekræfte adressen. Kommer den ikke, så kig i din spam-mappe.',
          en: 'Choose **Create account**, enter your name and email, and pick a password.\n\nWe send you an email to confirm the address. If it does not arrive, check your spam folder.',
        },
      },
      {
        key: 'sign-in',
        title: { da: 'Log ind', en: 'Sign in' },
        body: {
          da: 'Log ind med den e-mail og adgangskode, du oprettede kontoen med.\n\nHar du glemt adgangskoden, så vælg **Glemt adgangskode** og følg linket i den e-mail, du får.',
          en: 'Sign in with the email and password you created your account with.\n\nForgot your password? Choose **Forgot password** and follow the link in the email you receive.',
        },
      },
      {
        key: 'complete-your-profile',
        title: { da: 'Udfyld din profil', en: 'Complete your profile' },
        body: {
          da: 'Under **Konto** kan du tilføje et telefonnummer og rette dit navn.\n\nJo mere din profil er udfyldt, jo lettere er det at komme i kontakt med dig.',
          en: 'Under **Account** you can add a phone number and correct your name.\n\nThe more complete your profile is, the easier it is to reach you.',
        },
        access: 'signed-in',
      },
      {
        key: 'choose-your-language',
        title: { da: 'Vælg dit sprog', en: 'Choose your language' },
        body: {
          da: 'Skift sprog i menuen. Dit valg gemmes, og e-mails til dig følger det.',
          en: 'Switch language from the menu. Your choice is saved, and the emails we send you follow it.',
        },
      },
      {
        key: 'notifications',
        title: { da: 'Vælg hvordan vi kontakter dig', en: 'Choose how we contact you' },
        body: {
          da: 'Under **Notifikationer** vælger du, hvad du vil have besked om, og om det skal være på e-mail, sms eller i appen.',
          en: 'Under **Notifications** you choose what you hear about, and whether by email, text message or in the app.',
        },
        access: 'signed-in',
      },
      {
        key: 'find-help',
        title: { da: 'Find svar i hjælpecentret', en: 'Find answers in the help center' },
        body: {
          da: 'Søg efter et ord øverst på siden, eller gå ind i en kategori.\n\nFinder du ikke svaret, så kig i de ofte stillede spørgsmål.',
          en: 'Search for a word at the top of the page, or open a category.\n\nIf you cannot find the answer, look at the frequently asked questions.',
        },
      },
    ],
  },
  {
    key: 'using-the-app',
    kind: 'help',
    name: { da: 'Brug appen', en: 'Using the app' },
    description: { da: 'Sådan kommer du i gang på telefonen.', en: 'How to get started on your phone.' },
    display: 'list',
    icon: 'i-lucide-smartphone',
    parent: 'getting-started',
    access: 'public',
    articles: [
      {
        key: 'install-the-app',
        title: { da: 'Installer appen', en: 'Install the app' },
        body: {
          da: 'Hent appen i din telefons app-butik, og log ind med den samme konto som på hjemmesiden.',
          en: 'Get the app from your phone\'s app store, and sign in with the same account as on the website.',
        },
      },
      {
        key: 'push-notifications',
        title: { da: 'Slå notifikationer til', en: 'Turn on notifications' },
        body: {
          da: 'Når appen spørger, så tillad notifikationer. Du kan altid slå dem fra igen i telefonens indstillinger.',
          en: 'Allow notifications when the app asks. You can turn them off again in your phone\'s settings at any time.',
        },
      },
    ],
  },
  {
    key: 'taking-part',
    kind: 'help',
    name: { da: 'Når du deltager', en: 'Taking part' },
    description: { da: 'Før, under og efter.', en: 'Before, during and after.' },
    display: 'list',
    icon: 'i-lucide-hand-heart',
    access: 'signed-in',
    articles: [
      {
        key: 'before-you-start',
        title: { da: 'Før din første dag', en: 'Before your first day' },
        body: {
          da: 'Læs din plan igennem, og sørg for at vide, hvor og hvornår du skal møde.\n\n- Tjek dine vagter dagen før\n- Gem kontaktoplysningerne på din holdleder\n- Mød i god tid',
          en: 'Read through your plan, and make sure you know where and when to show up.\n\n- Check your shifts the day before\n- Save your team lead\'s contact details\n- Arrive in good time',
        },
      },
      {
        key: 'what-to-bring',
        title: { da: 'Hvad skal du have med', en: 'What to bring' },
        body: {
          da: '- Tøj efter vejret og gode sko\n- En vandflaske\n- Din telefon, opladet\n\nDet, du skal bruge til opgaven, får du udleveret.',
          en: '- Clothes for the weather and good shoes\n- A water bottle\n- Your phone, charged\n\nWhat you need for the job itself is handed out to you.',
        },
      },
      {
        key: 'after-you-finish',
        title: { da: 'Når du er færdig', en: 'When you are done' },
        body: {
          da: 'Meld dig ud hos din holdleder, og aflever det udstyr, du har lånt.',
          en: 'Check out with your team lead, and hand back any equipment you borrowed.',
        },
        status: 'draft',
      },
      {
        key: 'your-schedule',
        title: { da: 'Find din plan', en: 'Find your schedule' },
        body: {
          da: 'Dine vagter står på din forside. Ændrer noget sig, får du besked.',
          en: 'Your shifts are on your home page. If anything changes, we let you know.',
        },
      },
      {
        key: 'if-you-cannot-come',
        title: { da: 'Hvis du ikke kan komme', en: 'If you cannot come' },
        body: {
          da: 'Giv besked så tidligt som muligt, så en anden kan tage din plads. Skriv til din holdleder, eller afmeld vagten i oversigten.',
          en: 'Let us know as early as you can, so someone else can take your place. Write to your team lead, or cancel the shift in your overview.',
        },
      },
      {
        key: 'safety-basics',
        title: { da: 'Sikkerhed', en: 'Safety basics' },
        body: {
          da: 'Kend vej til nærmeste udgang og førstehjælp. Ser du noget, der ikke er sikkert, så sig det med det samme til en ansvarlig.',
          en: 'Know the way to the nearest exit and first aid. If you see something unsafe, tell someone in charge straight away.',
        },
      },
    ],
  },
  {
    key: 'your-account',
    kind: 'help',
    name: { da: 'Din konto', en: 'Your account' },
    display: 'accordion',
    icon: 'i-lucide-user-cog',
    access: 'signed-in',
    articles: [
      {
        key: 'change-password',
        title: { da: 'Skift adgangskode', en: 'Change your password' },
        body: {
          da: 'Gå til **Konto**, vælg **Sikkerhed**, og skriv din nuværende og din nye adgangskode.',
          en: 'Go to **Account**, choose **Security**, and enter your current and your new password.',
        },
      },
      {
        key: 'change-email',
        title: { da: 'Skift e-mail', en: 'Change your email' },
        body: {
          da: 'Skriv den nye adresse under **Konto**. Vi sender et link, som du skal bekræfte, før den bliver skiftet.',
          en: 'Enter the new address under **Account**. We send a link you confirm before it changes.',
        },
      },
      {
        key: 'download-your-data',
        title: { da: 'Hent dine data', en: 'Download your data' },
        body: {
          da: 'Under **Konto** kan du hente en fil med de oplysninger, vi har om dig.',
          en: 'Under **Account** you can download a file with the information we hold about you.',
        },
      },
      {
        key: 'delete-your-account',
        title: { da: 'Slet din konto', en: 'Delete your account' },
        body: {
          da: 'Du kan slette din konto under **Konto**. Det kan ikke fortrydes.',
          en: 'You can delete your account under **Account**. It cannot be undone.',
        },
      },
    ],
  },
  {
    key: 'for-staff',
    kind: 'help',
    name: { da: 'For ansvarlige', en: 'For staff' },
    description: { da: 'Sådan holder du hjælpecentret opdateret.', en: 'How to keep the help center up to date.' },
    display: 'list',
    icon: 'i-lucide-shield',
    access: 'staff',
    articles: [
      {
        key: 'write-an-article',
        title: { da: 'Skriv og udgiv en artikel', en: 'Write and publish an article' },
        body: {
          da: 'Opret artiklen i en kategori, skriv titel og tekst på alle sprog, og udgiv den. Indtil da er den en kladde, som kun ansvarlige kan se.',
          en: 'Create the article in a category, write its title and text in every language, and publish it. Until then it is a draft only staff can see.',
        },
      },
      {
        key: 'send-an-article',
        title: { da: 'Send en artikel til folk', en: 'Send an article to people' },
        body: {
          da: 'Vælg en eller flere artikler, vælg modtagerne, og send et link på e-mail eller sms.',
          en: 'Pick one or more articles, choose who gets them, and send a link by email or text message.',
        },
      },
      {
        key: 'build-a-checklist',
        title: { da: 'Lav en tjekliste', en: 'Build an onboarding checklist' },
        body: {
          da: 'En tjekliste samler de artikler, nye skal læse. Vælg artiklerne i den rækkefølge, de skal læses i.',
          en: 'A checklist gathers the articles newcomers should read. Pick the articles in the order they should be read.',
        },
      },
      {
        key: 'follow-progress',
        title: { da: 'Følg med i, hvem der har læst', en: 'Follow checklist progress' },
        body: {
          da: 'På tjeklistens side kan du se, hvem der har læst hvad, og sende en påmindelse til dem, der mangler.',
          en: 'On the checklist\'s page you can see who has read what, and remind the people who have not.',
        },
        status: 'draft',
      },
    ],
  },
  {
    key: 'faq',
    kind: 'faq',
    name: { da: 'Ofte stillede spørgsmål', en: 'Frequently asked questions' },
    display: 'accordion',
    icon: 'i-lucide-circle-help',
    access: 'public',
    articles: [
      {
        key: 'faq-cost',
        title: { da: 'Koster det noget at være med?', en: 'Does it cost anything to take part?' },
        body: {
          da: 'Nej. Det er gratis at oprette en konto og at melde sig.',
          en: 'No. Creating an account and signing up are free.',
        },
      },
      {
        key: 'faq-internal-guides',
        title: { da: 'Hvor finder jeg de interne vejledninger?', en: 'Where do I find the internal guides?' },
        body: {
          da: 'Når du er logget ind, finder du dem i hjælpecentret under **Når du deltager**.',
          en: 'Once you are signed in, you find them in the help center under **Taking part**.',
        },
        access: 'signed-in',
      },
      {
        key: 'faq-staff-contact',
        title: { da: 'Hvem svarer på spørgsmål fra deltagere?', en: 'Who answers questions from participants?' },
        body: {
          da: 'Spørgsmål kommer ind i den fælles indbakke. Tag dem på skift, og svar inden for to dage.',
          en: 'Questions arrive in the shared inbox. Take turns, and answer within two days.',
        },
        access: 'staff',
      },
      {
        key: 'faq-age',
        title: { da: 'Er der en aldersgrænse?', en: 'Is there an age limit?' },
        body: {
          da: 'Nogle opgaver kræver, at du er fyldt 18. Det står ved opgaven, når du melder dig.',
          en: 'Some jobs require you to be 18 or older. It says so on the job when you sign up.',
        },
      },
      {
        key: 'faq-friends',
        title: { da: 'Kan jeg melde mig sammen med en ven?', en: 'Can I sign up with a friend?' },
        body: {
          da: 'Ja. Skriv din vens navn i tilmeldingen, så prøver vi at sætte jer på samme hold.',
          en: 'Yes. Put your friend\'s name in the sign-up form, and we try to put you on the same team.',
        },
      },
      {
        key: 'faq-change-plans',
        title: { da: 'Kan jeg ændre mine planer, når jeg har meldt mig?', en: 'Can I change my plans after signing up?' },
        body: {
          da: 'Ja, så længe der er tid til det. Ret din tilmelding, eller skriv til os.',
          en: 'Yes, as long as there is time. Edit your sign-up, or write to us.',
        },
      },
    ],
  },
  {
    key: 'contact',
    kind: 'faq',
    name: { da: 'Kontakt', en: 'Contact' },
    description: { da: 'Hvem du kan spørge om hvad.', en: 'Who to ask about what.' },
    display: 'cards',
    icon: 'i-lucide-mail',
    access: 'public',
    articles: [
      {
        key: 'contact-account',
        title: { da: 'Spørgsmål om din konto', en: 'Questions about your account' },
        body: {
          da: 'Kan du ikke logge ind, eller er der fejl i dine oplysninger? Skriv til os, så hjælper vi.',
          en: 'Cannot sign in, or is something wrong in your details? Write to us and we will help.',
        },
        icon: 'i-lucide-user',
        links: [{ label: 'support@example.test', to: 'mailto:support@example.test', icon: 'i-lucide-mail' }],
      },
      {
        key: 'contact-feedback',
        title: { da: 'Idéer og ris og ros', en: 'Ideas and feedback' },
        body: {
          da: 'Vi vil gerne høre, hvad der fungerer, og hvad der kan blive bedre.',
          en: 'We would like to hear what works, and what could be better.',
        },
        icon: 'i-lucide-message-circle',
        links: [{ label: 'feedback@example.test', to: 'mailto:feedback@example.test', icon: 'i-lucide-mail' }],
      },
      {
        key: 'contact-partners',
        title: { da: 'Samarbejde', en: 'Working with us' },
        body: {
          da: 'Vil du samarbejde med os som forening eller virksomhed? Fortæl os lidt om jer.',
          en: 'Would you like to work with us as a club or a business? Tell us a little about yourselves.',
        },
        icon: 'i-lucide-handshake',
        links: [{ label: 'partners@example.test', to: 'mailto:partners@example.test', icon: 'i-lucide-mail' }],
      },
    ],
  },
]

/** An item of a neutral checklist: the key of a neutral `help` article. Items whose article is not seeded are left out. */
export type NeutralHelpChecklist = {
  name: Text
  access: 'signed-in' | 'staff'
  items: Array<{ article: string, required: boolean }>
}

/**
 * The neutral checklists: `firstSteps` for every signed-in user, `operation` once per seeded operation (its name is
 * added after a dash), `staff` for the `staffRole`.
 */
export const NEUTRAL_HELP_CHECKLISTS: Readonly<Record<'firstSteps' | 'operation' | 'staff', NeutralHelpChecklist>> = {
  firstSteps: {
    name: { da: 'Første skridt', en: 'First steps' },
    access: 'signed-in',
    items: [
      { article: 'create-an-account', required: true },
      { article: 'complete-your-profile', required: true },
      { article: 'choose-your-language', required: false },
      { article: 'notifications', required: false },
      { article: 'install-the-app', required: false },
    ],
  },
  operation: {
    name: { da: 'Inden du møder ind', en: 'Before you arrive' },
    access: 'signed-in',
    items: [
      { article: 'before-you-start', required: true },
      { article: 'what-to-bring', required: true },
      { article: 'your-schedule', required: true },
      { article: 'safety-basics', required: true },
      { article: 'if-you-cannot-come', required: false },
    ],
  },
  staff: {
    name: { da: 'For nye ansvarlige', en: 'New staff' },
    access: 'staff',
    items: [
      { article: 'write-an-article', required: true },
      { article: 'send-an-article', required: true },
      { article: 'build-a-checklist', required: false },
    ],
  },
}
