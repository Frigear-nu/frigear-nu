import da from '../../i18n/lang/da.json'
import en from '../../i18n/lang/en.json'

export const subscriptionEmailMessages = { da: da.subscriptions.emails, en: en.subscriptions.emails }

export const escapeSubscriptionEmailHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function webUrl(value: string) {
  const url = URL.parse(value)
  if (url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url
}

export function membershipEmailLinks(config: ReturnType<typeof useRuntimeConfig>) {
  const { origin, portalLoginUrl } = config.subscriptions.renewalReminder
  const serverConfig = config as typeof config & { emailTemplates?: { siteUrl?: string } }
  const publicConfig = config.public as typeof config.public & { siteUrl?: string }
  const site = webUrl(origin || serverConfig.emailTemplates?.siteUrl || publicConfig.siteUrl || '')
  const path = publicConfig.subscriptions?.pages?.membership
  const page = site && path ? URL.parse(path, site.origin) : undefined
  const membership = page?.origin === site?.origin ? page : undefined
  if (membership) membership.hash = 'membership-billing'
  return { membership, portal: webUrl(portalLoginUrl) }
}

export async function membershipEmailRecipient(userId: number) {
  const member = (await loadUserRefs([userId])).get(userId)
  if (!member?.email) return
  const config = useRuntimeConfig().public as { i18n?: { defaultLocale?: string } }
  const language = member.locale ?? config.i18n?.defaultLocale ?? 'en'
  const locale = language.toLowerCase().split(/[-_]/)[0] === 'da' ? 'da' : 'en'
  const name = member.name?.trim()
  const messages = subscriptionEmailMessages[locale]
  const greeting = name ? messages.namedGreeting.replace('{name}', () => name) : messages.greeting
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
