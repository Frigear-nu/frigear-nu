import type { SeedForm } from '@frigear-nu/forms/utils'

// Ported from the old app's `content/forms` + `shared/schema/forms/applications.ts` + locale files.
// Recipients come from the environment so no address is hardcoded; without it submissions are
// only stored (and handed to `forms:submitted` listeners).
const recipients = (process.env.NUXT_FORMS_APPLICATIONS_TO ?? '').split(',').map(email => email.trim()).filter(Boolean)
const delivery = recipients.length ? { email: { to: recipients } } : undefined

/**
 * A form as a template managed in nuxt.config (`forms.managed`): type `template` (never public, whatever its status),
 * `<slug>-template`, "<name> template". Staff "Use template" in the admin to get an editable form under the plain slug
 * and name.
 */
export function asTemplate({ status: _status, ...form }: SeedForm): SeedForm {
  return { ...form, type: 'template', slug: `${form.slug}-template`, name: `${form.name} template` }
}

export const projectApplicationForm: SeedForm = {
  slug: 'project-application',
  name: 'Project funding application',
  status: 'draft',
  definition: {
    mode: 'stepped',
    storage: 'db',
    ...(delivery ? { delivery } : {}),
    steps: [
      {
        id: 'info',
        fields: [
          {
            key: 'infoText',
            type: 'markdown',
            content: {
              da: '**Sådan ansøger du om Frigear projektstøtte** 💸\n\nHvis dit projekt har flere dele der kan støttes med forskellige budgetter for at komme i luften, kan I udfylde formularen for det samlede projekt først – og til sidst vil du have mulighed for at ansøge om delelementer af projektet. _Det gør det nemmere for vores medlemmer at støtte med en andel hvis det fulde beløb ikke kan akkommoderes._\n\n**Eksempel – forskellige budgetter for samme slutmål**\n\n_Vi vil bygge en komplet skatepark til vores hood..._\n\n1. Fuld skatepark – budget: 350k\n\n2. Én halfpipe-rampe – budget: 25k\n\n3. Køb 5 rails – budget: 5k',
              en: '**How to apply for Frigear project funding** 💸\n\nIf your project has multiple parts that can be supported individually, you can run through the form and submit the application for full funding, and at the end you will have the option to apply again for smaller parts of the budget under the same project. _This makes it easier for our members to support you in case the full amount cannot be accommodated._\n\n**Example – different budgets for the same end goal**\n\n_We want to build a complete skatepark for our community..._\n\n1. Full skatepark – budget: 350k\n\n2. One halfpipe ramp – budget: 25k\n\n3. Buy 5 rails – budget: 5k',
            },
          },
        ],
      },
      {
        id: 'contactInfo',
        title: {
          da: 'Kontakt information',
          en: 'Contact info',
        },
        description: {
          da: 'Det her er for detaljer om dig som sender ansøgningen.',
          en: 'This step is for personal details about the person submitting the application.',
        },
        fields: [
          {
            key: 'fullName',
            type: 'text',
            required: true,
            label: {
              da: 'Fuldt navn',
              en: 'Full name',
            },
            placeholder: {
              da: 'Hej, hva hedder du?',
              en: 'Hei, What\'s your name?',
            },
            autocomplete: 'name',
          },
          {
            key: 'email',
            type: 'email',
            required: true,
            label: {
              da: 'E-mail',
              en: 'E-mail',
            },
            placeholder: {
              da: 'megasnazzyme(at)some.lol',
              en: 'megasnazzyme(at)some.lol',
            },
            autocomplete: 'email',
          },
          {
            key: 'phone',
            type: 'tel',
            label: {
              da: 'Dit eget fonnummer',
              en: 'Phone',
            },
            placeholder: {
              da: '66666666',
              en: '66666666',
            },
          },
        ],
      },
      {
        id: 'organizationInfo',
        title: {
          da: 'Information om jeres organisation',
          en: 'Information about your organization',
        },
        fields: [
          {
            key: 'organizationName',
            type: 'text',
            required: true,
            label: {
              da: 'Organisationens navn',
              en: 'Org. name',
            },
            placeholder: {
              da: 'Mega lækkert org-navn her...',
              en: 'Mega hot org-name',
            },
          },
          {
            key: 'organizationNumber',
            type: 'text',
            required: true,
            label: {
              da: 'CVR. Nr:',
              en: 'Organization number',
            },
            lookup: {
              type: 'company',
              country: 'DK',
              fill: {
                name: 'organizationName',
                address: 'organizationAddressStreet',
                postalCode: 'organizationAddressPostcode',
                city: 'organizationAddressCity',
              },
            },
          },
          {
            key: 'organizationAddressStreet',
            type: 'text',
            required: true,
            label: {
              da: 'Adresse',
              en: 'Address',
            },
            autocomplete: 'street-address',
          },
          {
            key: 'organizationAddressCo',
            type: 'text',
            label: {
              da: 'C/O',
              en: 'C/O',
            },
            description: {
              da: 'Evt. C/O, eller Att: person.',
              en: 'Potential C/O address, or Att: person',
            },
            placeholder: {
              da: 'Att: Sorte Slyngel...',
              en: 'Att: Jane Doe...',
            },
          },
          {
            key: 'organizationAddressPostcode',
            type: 'text',
            required: true,
            label: {
              da: 'Postnummer',
              en: 'Zipcode',
            },
            placeholder: {
              da: '6666',
              en: '6666',
            },
            autocomplete: 'postal-code',
          },
          {
            key: 'organizationAddressCity',
            type: 'text',
            required: true,
            label: {
              da: 'By',
              en: 'City',
            },
            placeholder: {
              da: 'Snævren By',
              en: 'Small Town',
            },
          },
          {
            key: 'organizationEmail',
            type: 'email',
            required: true,
            label: {
              da: 'E-mail',
              en: 'E-mail',
            },
            placeholder: {
              da: 'cool-name(at)hot-org.lol ...',
              en: 'cool-name(at)hot-org.lol ...',
            },
          },
          {
            key: 'organizationPhone',
            type: 'tel',
            label: {
              da: 'Fonnummer',
              en: 'Phone',
            },
            placeholder: {
              da: '42666642',
              en: '42666642',
            },
          },
          {
            key: 'paidStaffAmount',
            type: 'number',
            required: true,
            label: {
              da: 'Antal lønnede medarbejdere',
              en: 'Number of staff on payroll',
            },
            description: {
              da: 'Angiv 0, hvis organisationen ikke har lønnede medarbejdere.',
              en: 'Enter 0 if the organisation has no staff on payroll.',
            },
            placeholder: {
              da: '0',
              en: '0',
            },
            validation: {
              min: 0,
            },
          },
          {
            key: 'accountableParties',
            type: 'repeat',
            required: true,
            label: {
              da: 'Ansvarlige personer',
              en: 'Accountable persons',
            },
            repeat: {
              addLabel: { da: 'Tilføj ansvarlig person', en: 'Add accountable person' },
              fields: [
                { key: 'fullName', type: 'text', label: { da: 'Fuldt navn', en: 'Full name' }, required: true },
                { key: 'email', type: 'email', label: { da: 'E-mail', en: 'Email' }, required: true },
                { key: 'phone', type: 'tel', label: { da: 'Telefonnummer', en: 'Phone number' } },
              ],
            },
          },
        ],
      },
      {
        id: 'organizationAbout',
        title: {
          da: 'Om organisationen',
          en: 'About the organisation',
        },
        fields: [
          {
            key: 'organizationAbout',
            type: 'textarea',
            required: true,
            label: {
              da: 'Om jeres organisation',
              en: 'About organization',
            },
            description: {
              da: 'Skriv lidt om jer og jeres organisations formål m.v.',
              en: 'Write a little about what the purpose and mission of your organization is',
            },
            placeholder: {
              da: 'Hej, vi er xxx, -og vi laver faldskærme af restplast som ...',
              en: 'Hi, we are xxx, and we make parachutes from leftover plastic ...',
            },
          },
          {
            key: 'organizationWebsite',
            type: 'text',
            label: {
              da: 'Hjemmeside',
              en: 'Website',
            },
            autocomplete: 'url',
            validation: {
              pattern: '^(?:[Hh][Tt][Tt][Pp][Ss]?://)?(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\\.)+(?:[a-zA-Z]{2,63}|[Xx][Nn]--[a-zA-Z0-9-]{1,59})/?$',
              message: {
                da: 'Indtast et domænenavn, f.eks. https://forening.dk.',
                en: 'Enter a domain name, for example https://example.org.',
              },
            },
          },
          {
            key: 'organizationFacebook',
            type: 'text',
            icon: 'i-simple-icons-facebook',
            suggestedValue: 'https://www.facebook.com/',
            label: {
              da: 'Facebook',
              en: 'Facebook',
            },
          },
          {
            key: 'organizationInstagram',
            type: 'text',
            icon: 'i-simple-icons-instagram',
            suggestedValue: 'https://www.instagram.com/',
            label: {
              da: 'Instagram',
              en: 'Instagram',
            },
          },
          {
            key: 'organizationTikTok',
            type: 'text',
            icon: 'i-simple-icons-tiktok',
            suggestedValue: 'https://www.tiktok.com/',
            label: {
              da: 'TikTok',
              en: 'TikTok',
            },
          },
          {
            key: 'organizationYouTube',
            type: 'text',
            icon: 'i-simple-icons-youtube',
            suggestedValue: 'https://www.youtube.com/',
            label: {
              da: 'YouTube',
              en: 'YouTube',
            },
          },
          {
            key: 'organizationLinkedIn',
            type: 'text',
            icon: 'i-simple-icons-linkedin',
            suggestedValue: 'https://www.linkedin.com/',
            label: {
              da: 'LinkedIn',
              en: 'LinkedIn',
            },
          },
          {
            key: 'organizationOtherSocialMedia',
            type: 'repeat',
            label: {
              da: 'Andre sociale medier',
              en: 'Other social media',
            },
            repeat: {
              addLabel: { da: 'Tilføj andet socialt medie', en: 'Add other social media' },
              fields: [
                { key: 'platform', type: 'text', label: { da: 'Platform', en: 'Platform' }, required: true },
                { key: 'profile', type: 'text', label: { da: 'Profillink eller brugernavn', en: 'Profile link or username' } },
              ],
            },
          },
        ],
      },
      {
        id: 'projectInfo',
        title: {
          da: 'Om projektet',
          en: 'About the project',
        },
        fields: [
          {
            key: 'projectName',
            type: 'text',
            required: true,
            label: {
              da: 'Projektets navn',
              en: 'Project name',
            },
          },
          {
            key: 'requestedAmount',
            type: 'number',
            required: true,
            label: {
              da: 'Ansøgt beløb (DKK)',
              en: 'Amount requested (DKK)',
            },
            validation: { min: 1 },
          },
          {
            key: 'projectStartDate',
            type: 'date',
            label: {
              da: 'Projektets startdato',
              en: 'Project start date',
            },
          },
          {
            key: 'projectEndDate',
            type: 'date',
            label: {
              da: 'Projektets slutdato',
              en: 'Project end date',
            },
          },
        ],
      },
      {
        id: 'financialInfo',
        title: {
          da: 'Økonomi',
          en: 'Finances',
        },
        fields: [
          {
            key: 'bankName',
            type: 'text',
            required: true,
            label: {
              da: 'Banknavn',
              en: 'Bank name',
            },
          },
          {
            key: 'regNr',
            type: 'text',
            required: true,
            draft: false,
            label: {
              da: 'Reg. Nr.',
              en: 'Reg. Nr.',
            },
            validation: {
              minLength: 4,
              maxLength: 4,
            },
          },
          {
            key: 'accountNumber',
            type: 'text',
            required: true,
            draft: false,
            label: {
              da: 'Kontonummer',
              en: 'Account number',
            },
          },
          {
            key: 'annualBudget',
            type: 'number',
            required: true,
            label: {
              da: 'Årligt org. budget',
              en: 'Annual budget',
            },
            description: {
              da: 'Jeres samlede budget for hele organisationen.',
              en: 'The entire annual budget of your organization',
            },
            validation: {
              min: 0,
            },
          },
          {
            key: 'ownContribution',
            type: 'number',
            required: true,
            label: {
              da: 'Eget bidrag',
              en: 'Own contribution',
            },
            description: {
              da: 'Hvor meget tænker i selv at lægge af midler i projektet?',
              en: 'How much do you intend to bring to the table for the project yourselves?',
            },
            validation: {
              min: 0,
            },
          },
          {
            key: 'financialPatrons',
            type: 'textarea',
            label: {
              da: 'Andre bidragsydere til projektet',
              en: 'Other financial patrons?',
            },
            description: {
              da: 'Er projektet yderligere støttet af midler fra andre?',
              en: 'Is parts of the project funded from other parties?',
            },
            placeholder: {
              da: 'Ja, da . . . Min moster smider tusind dask . . ',
              en: 'Yes, since . . . My aunt chips in a thousand . .',
            },
          },
        ],
      },
      {
        id: 'branding',
        title: {
          da: 'Profil og materiale',
          en: 'Branding',
        },
        fields: [
          {
            key: 'logo',
            type: 'file',
            required: true,
            label: {
              da: 'Logo(er)',
              en: 'Logo(s)',
            },
            multiple: true,
            validation: {
              accept: [
                'image/*',
                'application/pdf',
              ],
            },
          },
          {
            key: 'relevantImages',
            type: 'file',
            required: true,
            label: {
              da: 'Relevante billeder',
              en: 'Relevant images',
            },
            multiple: true,
            validation: {
              accept: [
                'image/*',
              ],
            },
          },
          {
            key: 'threeLineOrgPitch',
            type: 'textarea',
            required: true,
            label: {
              da: 'Jeres vildt fede projekt-pitch',
              en: '3-line project pitch',
            },
          },
          {
            key: 'otherMedia',
            type: 'file',
            label: {
              da: 'Andet materiale',
              en: 'Other media files',
            },
            multiple: true,
          },
          {
            key: 'assemblyMemberDisclosure',
            type: 'markdown',
            content: {
              da: 'Hvis ansøgningen vises for Frigears medlemmer før generalforsamlingen, kan de se organisationens navn og CVR-nummer, projektets navn og datoer, det ansøgte beløb, links og de logoer og billeder, I har uploadet. Kontakt- og bankoplysninger deles ikke.',
              en: 'If your application is shared with Frigear members before the general assembly, they can see your organisation name and CVR number, project name and dates, requested amount, links and uploaded logos and images. Contact and bank details are kept private.',
            },
          },
          {
            key: 'termsInfo',
            type: 'markdown',
            content: {
              da: 'Jeg har læst og accepterer Frigears [betingelser](https://frigear.nu/legal/terms) og [privatlivspolitik](https://frigear.nu/legal/gdpr).',
              en: 'I have read and accept Frigear\'s [Terms & Conditions](https://frigear.nu/legal/terms) and [Privacy Policy](https://frigear.nu/legal/gdpr).',
            },
          },
          {
            key: 'acceptTerms',
            type: 'checkbox',
            required: true,
            label: {
              da: 'Jeg accepterer',
              en: 'I accept',
            },
          },
        ],
      },
    ],
    submit: {
      allowResubmit: {
        keep: [
          'fullName',
          'email',
          'phone',
          'organizationName',
          'organizationNumber',
          'organizationAddressStreet',
          'organizationAddressCo',
          'organizationAddressPostcode',
          'organizationAddressCity',
          'accountableParties',
          'organizationEmail',
          'organizationPhone',
          'organizationAbout',
          'organizationWebsite',
          'organizationFacebook',
          'organizationInstagram',
          'organizationTikTok',
          'organizationYouTube',
          'organizationLinkedIn',
          'organizationOtherSocialMedia',
          'projectName',
          'projectStartDate',
          'projectEndDate',
          'bankName',
          'regNr',
          'accountNumber',
          'financialPatrons',
        ],
      },
    },
  },
}

export const boardMemberApplicationForm: SeedForm = {
  slug: 'board-member-application',
  name: 'Board member application',
  status: 'draft',
  definition: {
    mode: 'stepped',
    storage: 'db',
    ...(delivery ? { delivery } : {}),
    steps: [
      {
        id: 'background',
        title: {
          da: 'Kontakt information',
          en: 'Contact info',
        },
        description: {
          da: 'Om dig, der smækker ansøgningen afsted',
          en: 'About you who is applying',
        },
        fields: [
          {
            key: 'fullName',
            type: 'text',
            required: true,
            label: {
              da: 'Fuldt navn',
              en: 'Full name',
            },
            placeholder: {
              da: 'Hej, hva hedder du?',
              en: 'Hey, what\'s your name?',
            },
            autocomplete: 'name',
          },
          {
            key: 'email',
            type: 'email',
            required: true,
            label: {
              da: 'E-mail',
              en: 'E-mail',
            },
            placeholder: {
              da: 'megasnazzyme(at)some.lol',
              en: 'megasnazzyme(at)some.lol',
            },
            autocomplete: 'email',
          },
          {
            key: 'phone',
            type: 'tel',
            label: {
              da: 'Dit eget fonnummer',
              en: 'Phone',
            },
            placeholder: {
              da: '66666666',
              en: '66666666',
            },
          },
          {
            key: 'background',
            type: 'textarea',
            required: true,
            label: {
              da: 'Din bagrund..',
              en: 'Background',
            },
          },
          {
            key: 'attachments',
            type: 'file',
            label: {
              da: 'Filer, CV...',
              en: 'Files, CV...',
            },
            multiple: true,
          },
          {
            key: 'assemblyMemberDisclosure',
            type: 'markdown',
            content: {
              da: 'Hvis dit kandidatur vises for Frigears medlemmer før generalforsamlingen, kan de se dit navn, din baggrund og dit profilbillede, hvis du har et. Kontaktoplysninger og vedhæftede filer deles ikke.',
              en: 'If your candidacy is shared with Frigear members before the general assembly, they can see your name, background and profile photo if you have one. Contact details and attachments are kept private.',
            },
          },
          {
            key: 'termsInfo',
            type: 'markdown',
            content: {
              da: 'Jeg har læst og accepterer Frigears [betingelser](https://frigear.nu/legal/terms) og [privatlivspolitik](https://frigear.nu/legal/gdpr).',
              en: 'I have read and accept Frigear\'s [Terms & Conditions](https://frigear.nu/legal/terms) and [Privacy Policy](https://frigear.nu/legal/gdpr).',
            },
          },
          {
            key: 'acceptTerms',
            type: 'checkbox',
            required: true,
            label: {
              da: 'Jeg accepterer',
              en: 'I accept',
            },
          },
        ],
      },
    ],
  },
}
