export const escapeSubscriptionEmailHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export async function membershipEmailRecipient(userId: number) {
  const member = (await loadUserRefs([userId])).get(userId)
  if (!member?.email) return
  const config = useRuntimeConfig().public as { i18n?: { defaultLocale?: string } }
  const language = member.locale ?? config.i18n?.defaultLocale ?? 'en'
  const locale = language.toLowerCase().split(/[-_]/)[0] === 'da' ? 'da' : 'en'
  const name = member.name?.trim()
  const greeting = locale === 'da'
    ? (name ? `Hej ${name},` : 'Hej,')
    : (name ? `Hi ${name},` : 'Hi,')
  return { email: member.email, name, locale, greeting }
}

export async function dispatchMembershipEmail(
  recipient: NonNullable<Awaited<ReturnType<typeof membershipEmailRecipient>>>,
  template: string,
  copy: { subject: string, message: string, action?: { url: string, label: string } },
) {
  const { subject, message, action } = copy
  const { email, name, locale, greeting } = recipient
  const escape = escapeSubscriptionEmailHtml
  await dispatchEmailNotification({
    to: email,
    subject,
    text: `${greeting}\n\n${message}${action ? `\n\n${action.label}: ${action.url}` : ''}`,
    body: `<p>${escape(greeting)}</p><p>${escape(message)}</p>`
      + (action ? `<p><a href="${escape(action.url)}">${escape(action.label)}</a></p>` : ''),
    template: {
      name: template,
      locale,
      props: { name, subject, greeting, message, ...(action ? { url: action.url, actionLabel: action.label } : {}) },
    },
  })
}
