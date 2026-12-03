// The neutral conversations of the inbox seed: generic questions and answers, written in Danish and English, that name
// no organisation, venue or place. Each seeded thread takes one, in the language of the person who wrote. `{name}` is
// the person's first name, `{staff}` the staff member's.

/** A text per language (`da`, `en`). */
export type InboxSeedText = { da: string, en: string }

/**
 * One conversation: the subject, the person's first message, staff's answer, the person's follow-up, staff's closing
 * answer, and an internal note. A thread uses as many of them as its status needs.
 */
export type InboxSeedConversation = {
  key: string
  subject: InboxSeedText
  opening: InboxSeedText
  reply: InboxSeedText
  followUp: InboxSeedText
  closing: InboxSeedText
  note: InboxSeedText
}

export const NEUTRAL_INBOX_CONVERSATIONS: InboxSeedConversation[] = [
  {
    key: 'sign-up',
    subject: { da: 'Spørgsmål om tilmelding', en: 'Question about signing up' },
    opening: {
      da: 'Hej! Jeg vil gerne være med, men jeg kan ikke finde ud af, om tilmeldingen stadig er åben. Kan I hjælpe?',
      en: 'Hi! I would like to take part, but I cannot tell whether sign-up is still open. Can you help?',
    },
    reply: {
      da: 'Hej {name}, tak for din besked. Tilmeldingen er åben, og du finder formularen, når du er logget ind. Skriv endelig, hvis noget driller.',
      en: 'Hi {name}, thank you for writing. Sign-up is open, and you will find the form once you are signed in. Let us know if anything gets in the way.',
    },
    followUp: { da: 'Tak, nu er jeg tilmeldt!', en: 'Thanks, I have signed up now!' },
    closing: { da: 'Dejligt, vi glæder os til at se dig. Venlig hilsen {staff}', en: 'Great, we look forward to seeing you. Best wishes, {staff}' },
    note: { da: 'Har tjekket, at formularen er åben.', en: 'Checked that the form is open.' },
  },
  {
    key: 'sign-in',
    subject: { da: 'Jeg kan ikke logge ind', en: 'I cannot sign in' },
    opening: {
      da: 'Jeg har prøvet at logge ind flere gange, men får besked om, at adgangskoden er forkert. Hvad gør jeg?',
      en: 'I have tried to sign in several times, but it says my password is wrong. What should I do?',
    },
    reply: {
      da: 'Hej {name}. Brug "Glemt adgangskode" på login-siden, så får du et link på e-mail. Kig også i spam-mappen.',
      en: 'Hi {name}. Use "Forgot password" on the sign-in page and you will get a link by email. Do check your spam folder too.',
    },
    followUp: { da: 'Det virkede, tusind tak.', en: 'That worked, thank you so much.' },
    closing: { da: 'Godt at høre. God dag!', en: 'Glad to hear it. Have a good day!' },
    note: { da: 'Kontoen findes og er ikke låst.', en: 'The account exists and is not locked.' },
  },
  {
    key: 'contact-details',
    subject: { da: 'Nye kontaktoplysninger', en: 'New contact details' },
    opening: {
      da: 'Jeg har fået nyt telefonnummer. Kan I opdatere det, eller skal jeg selv gøre det?',
      en: 'I have a new phone number. Can you update it, or should I do it myself?',
    },
    reply: {
      da: 'Hej {name}. Du kan selv ændre det under din konto, så er det med det samme. Sig til, hvis det ikke lykkes.',
      en: 'Hi {name}. You can change it yourself under your account, and it takes effect straight away. Tell us if it does not work.',
    },
    followUp: { da: 'Fundet og rettet. Tak!', en: 'Found it and changed it. Thanks!' },
    closing: { da: 'Perfekt, tak fordi du holder det opdateret.', en: 'Perfect, thank you for keeping it up to date.' },
    note: { da: 'Henviser til kontosiden i stedet for at rette manuelt.', en: 'Pointing to the account page rather than changing it by hand.' },
  },
  {
    key: 'schedule',
    subject: { da: 'Hvornår får jeg min plan?', en: 'When will I get my schedule?' },
    opening: {
      da: 'Hej, jeg er blevet godkendt, men kan ikke se nogen vagter endnu. Hvornår kommer planen?',
      en: 'Hi, I have been approved but cannot see any shifts yet. When will the schedule be out?',
    },
    reply: {
      da: 'Hej {name}. Planen bliver lagt ud et par uger før start, og du får besked, når den er klar.',
      en: 'Hi {name}. The schedule is published a few weeks before the start, and you will be notified when it is ready.',
    },
    followUp: { da: 'Okay, kan jeg ønske bestemte dage?', en: 'Okay, can I ask for particular days?' },
    closing: {
      da: 'Ja, skriv dine ønsker her i tråden, så tager vi dem med, når planen lægges. Venlig hilsen {staff}',
      en: 'Yes, write your wishes in this thread and we will take them into account when the schedule is made. Best wishes, {staff}',
    },
    note: { da: 'Ønsker noteret til planlægningen.', en: 'Wishes noted for the planning.' },
  },
  {
    key: 'bring-a-friend',
    subject: { da: 'Kan jeg tage en ven med?', en: 'Can I bring a friend?' },
    opening: {
      da: 'Min ven vil også gerne hjælpe til. Kan vi komme på samme hold?',
      en: 'My friend would like to help out too. Can we be on the same team?',
    },
    reply: {
      da: 'Hej {name}. Din ven skal tilmelde sig selv, og skriv så begges navne her, så prøver vi at sætte jer sammen.',
      en: 'Hi {name}. Your friend needs to sign up on their own; then write both names here and we will try to put you together.',
    },
    followUp: { da: 'Hun er tilmeldt nu, under samme hold som mig.', en: 'She has signed up now, for the same team as me.' },
    closing: { da: 'Tak, vi har sat jer sammen.', en: 'Thanks, we have put you together.' },
    note: { da: 'Begge tilmeldt, samme hold.', en: 'Both signed up, same team.' },
  },
  {
    key: 'cancel',
    subject: { da: 'Jeg må desværre melde fra', en: 'I have to cancel, sorry' },
    opening: {
      da: 'Jeg er blevet syg og kan desværre ikke komme på lørdag. Undskyld det sene afbud.',
      en: 'I have fallen ill and cannot come on Saturday, sorry. Apologies for the late notice.',
    },
    reply: {
      da: 'Hej {name}. Tak fordi du giver besked, og god bedring! Vi finder en afløser.',
      en: 'Hi {name}. Thank you for letting us know, and get well soon! We will find someone to cover.',
    },
    followUp: { da: 'Tak for forståelsen.', en: 'Thank you for understanding.' },
    closing: { da: 'Selvfølgelig. Vi ses næste gang.', en: 'Of course. See you next time.' },
    note: { da: 'Vagten er sat til at blive dækket af en anden.', en: 'The shift is marked to be covered by someone else.' },
  },
  {
    key: 'lost-item',
    subject: { da: 'Glemt taske', en: 'Left a bag behind' },
    opening: {
      da: 'Jeg glemte en sort rygsæk i går. Er der nogen, der har fundet den?',
      en: 'I left a black backpack behind yesterday. Has anyone found it?',
    },
    reply: {
      da: 'Hej {name}. Vi har en sort rygsæk i hittegodset. Kan du beskrive, hvad der er i den?',
      en: 'Hi {name}. We have a black backpack in lost property. Can you describe what is in it?',
    },
    followUp: { da: 'Der er en blå drikkedunk og en notesbog.', en: 'There is a blue water bottle and a notebook.' },
    closing: { da: 'Det er den! Du kan hente den i informationen.', en: 'That is the one! You can pick it up at the information desk.' },
    note: { da: 'Rygsækken ligger i hittegodskassen.', en: 'The backpack is in the lost property box.' },
  },
  {
    key: 'dietary',
    subject: { da: 'Mad og allergier', en: 'Food and allergies' },
    opening: {
      da: 'Jeg har nøddeallergi. Er der mad til mig, når jeg er på vagt?',
      en: 'I have a nut allergy. Will there be food for me while I am on shift?',
    },
    reply: {
      da: 'Hej {name}. Ja, skriv din allergi i din profil, så får køkkenet besked. Der er altid et nøddefrit alternativ.',
      en: 'Hi {name}. Yes, add your allergy to your profile and the kitchen will know. There is always a nut-free option.',
    },
    followUp: { da: 'Gjort. Tak for svaret.', en: 'Done. Thanks for the answer.' },
    closing: { da: 'Selv tak!', en: 'You are welcome!' },
    note: { da: 'Køkkenet har fået besked.', en: 'The kitchen has been told.' },
  },
  {
    key: 'accessibility',
    subject: { da: 'Tilgængelighed', en: 'Accessibility' },
    opening: {
      da: 'Jeg bruger kørestol. Er der opgaver, jeg kan tage, og er der adgang uden trapper?',
      en: 'I use a wheelchair. Are there tasks I can take on, and is there step-free access?',
    },
    reply: {
      da: 'Hej {name}. Ja, der er niveaufri adgang de fleste steder, og flere opgaver passer fint. Vi ringer dig gerne op og finder det rette.',
      en: 'Hi {name}. Yes, there is step-free access in most places, and several tasks would suit you well. We are happy to call you to find the right one.',
    },
    followUp: { da: 'Det vil jeg gerne. Hverdage efter kl. 16 passer bedst.', en: 'I would like that. Weekdays after 4 pm suit me best.' },
    closing: { da: 'Vi ringer i morgen eftermiddag. Venlig hilsen {staff}', en: 'We will call tomorrow afternoon. Best wishes, {staff}' },
    note: { da: 'Aftalt opkald, se tråden.', en: 'Call arranged, see the thread.' },
  },
  {
    key: 'my-data',
    subject: { da: 'Mine oplysninger', en: 'My personal data' },
    opening: {
      da: 'Hvilke oplysninger har I om mig, og hvordan får jeg dem slettet, hvis jeg ikke vil være med mere?',
      en: 'What information do you hold about me, and how do I get it deleted if I no longer want to take part?',
    },
    reply: {
      da: 'Hej {name}. Du kan se og hente dine oplysninger under din konto, og du kan selv slette kontoen dér. Skriv, hvis du vil have hjælp.',
      en: 'Hi {name}. You can see and download your information under your account, and delete the account there yourself. Write if you would like help.',
    },
    followUp: { da: 'Tak, så har jeg det, jeg skal bruge.', en: 'Thanks, that is what I needed.' },
    closing: { da: 'Godt. Skriv igen, hvis der er mere.', en: 'Good. Write again if there is anything else.' },
    note: { da: 'Ingen sletning ønsket endnu.', en: 'No deletion requested yet.' },
  },
  {
    key: 'feedback',
    subject: { da: 'Ros og et forslag', en: 'Praise and a suggestion' },
    opening: {
      da: 'Tak for en god dag! Et lille forslag: det ville hjælpe med flere skilte ved indgangen.',
      en: 'Thanks for a great day! A small suggestion: more signs at the entrance would help.',
    },
    reply: {
      da: 'Hej {name}, tusind tak for de pæne ord og for forslaget. Vi tager det med til næste gang.',
      en: 'Hi {name}, thank you so much for the kind words and the suggestion. We will take it into account next time.',
    },
    followUp: { da: 'Lyder godt!', en: 'Sounds good!' },
    closing: { da: 'Tak igen. Venlig hilsen {staff}', en: 'Thanks again. Best wishes, {staff}' },
    note: { da: 'Forslaget er sendt videre til planlægningen.', en: 'Passed the suggestion on to the planning.' },
  },
]

/** The neutral mailboxes: a support mailbox reached by the contact form and email, and a general one by email. */
export const NEUTRAL_INBOX_MAILBOXES = [
  { key: 'support', name: { da: 'Support', en: 'Support' }, channels: ['email', 'form'] as const },
  { key: 'general', name: { da: 'Generelle spørgsmål', en: 'General questions' }, channels: ['email'] as const },
]
