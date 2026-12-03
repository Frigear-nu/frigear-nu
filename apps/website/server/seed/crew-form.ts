// The crew application form of the seeded operations (`modules.crew.form`): every operation gets its own copy. Crew
// requires a signed-in applicant (`access.auth: 'user'`) and stored submissions (`storage: 'db'`). The seed fills
// `name`, `email` and `phone` from the applicant's user, the rest with generated answers.
export const crewForm = {
  mode: 'stepped',
  storage: 'db',
  access: { availability: 'web', auth: 'user' },
  steps: [
    {
      id: 'about-you',
      title: { da: 'Om dig', en: 'About you' },
      fields: [
        { key: 'name', type: 'text', label: { da: 'Navn', en: 'Name' }, required: true, validation: { minLength: 2, maxLength: 120 } },
        { key: 'email', type: 'email', label: { da: 'E-mail', en: 'Email' }, required: true },
        { key: 'phone', type: 'tel', label: { da: 'Telefon', en: 'Phone' } },
        { key: 'birthDate', type: 'date', label: { da: 'Fødselsdato', en: 'Date of birth' } },
      ],
    },
    {
      id: 'crew',
      title: { da: 'Dit crew', en: 'Your crew' },
      fields: [
        {
          key: 'preferredTeam',
          type: 'radio',
          label: { da: 'Hvor vil du helst være?', en: 'Where would you like to be?' },
          required: true,
          options: [
            { value: 'bar', label: { da: 'I en bar', en: 'In a bar' } },
            { value: 'runners', label: { da: 'Runner', en: 'Runner' } },
            { value: 'build', label: { da: 'Opbygning og nedtagning', en: 'Build-up and teardown' } },
            { value: 'any', label: { da: 'Hvor der er brug for mig', en: 'Wherever I am needed' } },
          ],
        },
        {
          key: 'experience',
          type: 'radio',
          label: { da: 'Har du stået i en bar før?', en: 'Have you worked a bar before?' },
          required: true,
          options: [
            { value: 'first', label: { da: 'Nej, første gang', en: 'No, first time' } },
            { value: 'some', label: { da: 'Et par gange', en: 'A few times' } },
            { value: 'many', label: { da: 'Mange gange', en: 'Many times' } },
          ],
        },
        {
          key: 'previousCrews',
          type: 'textarea',
          label: { da: 'Hvor har du været crew før?', en: 'Where have you been on a crew before?' },
          showIf: { field: 'experience', op: 'neq', value: 'first' },
          validation: { maxLength: 500 },
        },
        {
          key: 'shirtSize',
          type: 'select',
          label: { da: 'T-shirt-størrelse', en: 'T-shirt size' },
          options: ['XS', 'S', 'M', 'L', 'XL', 'XXL'].map(size => ({ value: size.toLowerCase(), label: size })),
        },
        { key: 'shifts', type: 'number', label: { da: 'Hvor mange vagter vil du tage?', en: 'How many shifts would you like?' }, validation: { min: 1, max: 6 } },
      ],
    },
    {
      id: 'confirm',
      title: { da: 'Bekræft', en: 'Confirm' },
      fields: [
        { key: 'notes', type: 'textarea', label: { da: 'Andet vi bør vide?', en: 'Anything else we should know?' }, validation: { maxLength: 500 } },
        { key: 'consent', type: 'checkbox', label: { da: 'Jeg har læst crewreglerne', en: 'I have read the crew rules' }, required: true },
      ],
    },
  ],
}
