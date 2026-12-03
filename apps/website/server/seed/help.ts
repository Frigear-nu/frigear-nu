// Help center content of the seed (`modules.help`): categories with their articles, and checklists. Fictional, for the
// invented Engvej Festival and Christmas bar. Grants use the website's roles (`authorization.roles`) and its `bar` team
// ladder (`teams.ladders.bar`); keys become `demo-<key>` slugs.

export const helpCategories = [
  {
    key: 'before-you-arrive',
    name: { da: 'Før du kommer', en: 'Before you arrive' },
    description: { da: 'Det skal du vide, før din første vagt.', en: 'What to know before your first shift.' },
    icon: 'i-lucide-backpack',
    grants: ['public'],
    articles: [
      {
        key: 'how-to-join-the-crew',
        title: { da: 'Sådan kommer du med i crewet', en: 'How to join the crew' },
        body: {
          da: 'Opret en profil, og send en ansøgning fra operationens side. Vi svarer, så snart en holdleder har set den.\n\nDu kan følge din ansøgning under **Mit crew**.',
          en: 'Create a profile and apply from the operation\'s page. We answer as soon as a team lead has seen it.\n\nYou can follow your application under **My crew**.',
        },
      },
      {
        key: 'what-to-bring',
        title: { da: 'Hvad skal jeg have med?', en: 'What should I bring?' },
        body: {
          da: '- Lukkede sko, som du kan stå i hele dagen\n- Regntøj (det regner altid på engen)\n- Din telefon med appen, så du kan tjekke ind\n- En vandflaske',
          en: '- Closed shoes you can stand in all day\n- Rain gear (it always rains on the meadow)\n- Your phone with the app, so you can check in\n- A water bottle',
        },
      },
      {
        key: 'getting-to-engvej',
        title: { da: 'Sådan finder du festivalpladsen', en: 'Finding the festival ground' },
        body: {
          da: 'Crewindgangen ligger ved byggepladsen bag Ladescenen. Følg de gule skilte fra parkeringen.',
          en: 'The crew entrance is by the build yard behind the Barn Stage. Follow the yellow signs from the car park.',
        },
      },
    ],
  },
  {
    key: 'on-shift',
    name: { da: 'På vagt', en: 'On shift' },
    description: { da: 'Tjek ind, byt vagter og få dine fordele.', en: 'Check in, swap shifts and get your perks.' },
    icon: 'i-lucide-calendar-clock',
    grants: ['signed-in'],
    articles: [
      {
        key: 'check-in',
        title: { da: 'Tjek ind på din vagt', en: 'Checking in to your shift' },
        body: {
          da: 'Scan stationens kode med appen, når du møder ind. Din vagtleder kan også tjekke dig ind.',
          en: 'Scan the station\'s code with the app when you arrive. Your shift lead can also check you in.',
        },
      },
      {
        key: 'swap-a-shift',
        title: { da: 'Byt en vagt', en: 'Swapping a shift' },
        body: {
          da: 'Kan du ikke komme? Sæt vagten til bytte under **Mine vagter**. Den er din, indtil en anden har taget den.',
          en: 'Can\'t make it? Offer the shift for a swap under **My shifts**. It stays yours until someone else takes it.',
        },
      },
      {
        key: 'meals-and-drinks',
        title: { da: 'Mad og drikke på vagt', en: 'Meals and drinks on shift' },
        body: {
          da: 'Efter en vagt får du en madbillet og to drikkebilletter i appen. Vis dem i crewområdet.',
          en: 'After a shift you get a meal voucher and two drink vouchers in the app. Show them in the crew area.',
        },
      },
      {
        key: 'safety-on-site',
        title: { da: 'Sikkerhed på pladsen', en: 'Safety on site' },
        body: {
          da: 'Førstehjælpen ligger ved hovedstien og har åbent hele døgnet. Ring altid 112 ved alvorlige skader.',
          en: 'First aid is by the main path and is open day and night. Always call 112 for serious injuries.',
        },
      },
    ],
  },
  {
    key: 'for-bar-leads',
    name: { da: 'For barledere', en: 'For bar leads' },
    description: { da: 'Til dig, der leder en bar.', en: 'For you who run a bar.' },
    icon: 'i-lucide-beer',
    // BA (bar manager) and up on any bar team.
    grants: [{ kind: 'team', teamKind: 'bar', minRole: 'ba' }],
    articles: [
      {
        key: 'opening-the-bar',
        title: { da: 'Åbning af baren', en: 'Opening the bar' },
        body: {
          da: '1. Hent kassen i crewområdet\n2. Tjek hanerne og kølingen\n3. Fordel crewet på stationerne\n4. Giv runnerne besked om dagens varer',
          en: '1. Collect the till in the crew area\n2. Check the taps and the cooling\n3. Spread the crew over the stations\n4. Tell the runners what stock you need today',
        },
      },
      {
        key: 'closing-the-bar',
        title: { da: 'Lukning af baren', en: 'Closing the bar' },
        body: {
          da: 'Tæl kassen op med en anden fra holdet, og aflever den i crewområdet. Skriv svind i vagtrapporten.',
          en: 'Count the till with another person from the team and hand it in at the crew area. Note any waste in the shift report.',
        },
      },
    ],
  },
  {
    key: 'for-coordinators',
    name: { da: 'For koordinatorer', en: 'For coordinators' },
    icon: 'i-lucide-clipboard-list',
    grants: ['role:coordinator'],
    articles: [
      {
        key: 'planning-the-schedule',
        title: { da: 'Planlæg vagtplanen', en: 'Planning the shift schedule' },
        body: {
          da: 'Opret vagterne for opbygning, festival og nedtagning, og udgiv vagtplanen, når holdene er på plads.',
          en: 'Create the shifts for build-up, the festival and teardown, and publish the schedule once the teams are in place.',
        },
      },
    ],
  },
  {
    key: 'faq',
    kind: 'faq',
    display: 'accordion',
    name: { da: 'Ofte stillede spørgsmål', en: 'Frequently asked questions' },
    grants: ['public'],
    articles: [
      {
        key: 'faq-age',
        title: { da: 'Hvor gammel skal jeg være?', en: 'How old do I have to be?' },
        body: { da: 'Du skal være fyldt 18 år for at stå i en bar.', en: 'You must be 18 or over to work a bar.' },
      },
      {
        key: 'faq-ticket',
        title: { da: 'Får jeg en billet?', en: 'Do I get a ticket?' },
        body: {
          da: 'Ja. Tager du mindst tre vagter, får du adgang til hele festivalen.',
          en: 'Yes. Take at least three shifts and you get access to the whole festival.',
        },
      },
      {
        key: 'faq-friends',
        title: { da: 'Kan jeg stå i bar med mine venner?', en: 'Can I work with my friends?' },
        body: {
          da: 'Skriv det i ansøgningen, så prøver holdlederne at sætte jer på samme hold.',
          en: 'Say so in your application, and the team leads will try to put you on the same team.',
        },
      },
    ],
  },
]

export const helpChecklists = [
  {
    name: { da: 'Ny i crewet', en: 'New on the crew' },
    items: ['how-to-join-the-crew', 'what-to-bring', 'check-in', 'swap-a-shift'],
  },
  {
    name: { da: 'Klar til Engvej Festival', en: 'Ready for Engvej Festival' },
    operation: 'festival',
    items: ['how-to-join-the-crew', 'what-to-bring', 'getting-to-engvej', 'check-in', { article: 'safety-on-site', required: false }],
  },
  {
    name: { da: 'Klar til julebaren', en: 'Ready for the Christmas bar' },
    operation: 'xmas',
    items: ['check-in', 'swap-a-shift', { article: 'meals-and-drinks', required: false }],
  },
  {
    name: { da: 'Ny barleder', en: 'New bar lead' },
    grants: [{ kind: 'team', teamKind: 'bar', minRole: 'ba' }],
    items: ['opening-the-bar', 'closing-the-bar'],
  },
]
