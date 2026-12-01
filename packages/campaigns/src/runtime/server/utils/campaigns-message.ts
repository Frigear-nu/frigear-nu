import type { EmailNotification } from '@frigear-nu/notify/types'
import { renderMarkdown } from '@frigear-nu/ui/markdown'
import type { CampaignContent, CampaignKind } from '../../../types'
import { campaignUnsubscribeHeaders, rewriteCampaignLinks } from '../../utils/delivery'
import { renderCampaignTemplate } from '../../utils/owners'
import { translate } from '../../utils'

// What one recipient of a campaign gets: the texts in their language, every tracked link rewritten to its short link
// with the delivery token, the unsubscribe and preferences links, the `List-Unsubscribe` headers and, with
// `trackOpens`, the open pixel.

type FooterTexts = { footer: string, unsubscribe: string, preferences: string, smsStop: string }

const FOOTERS: Record<CampaignKind, Record<'en' | 'da', FooterTexts>> = {
  lists: {
    en: { footer: 'You get this because you signed up for it.', unsubscribe: 'Unsubscribe', preferences: 'Your subscriptions', smsStop: 'Unsubscribe' },
    da: { footer: 'Du får dette, fordi du har tilmeldt dig.', unsubscribe: 'Afmeld', preferences: 'Dine tilmeldinger', smsStop: 'Afmeld' },
  },
  people: {
    en: { footer: 'You get this because you have an account here.', unsubscribe: 'Stop these emails', preferences: 'Notification settings', smsStop: 'Stop' },
    da: { footer: 'Du får dette, fordi du har en konto her.', unsubscribe: 'Stop disse e-mails', preferences: 'Indstillinger for notifikationer', smsStop: 'Stop' },
  },
}

/** The footer of a managed message (its owner's name in it). */
const OWNER_FOOTERS: Record<'en' | 'da', (owner: string) => string> = {
  en: owner => `You get this because you are part of ${owner}.`,
  da: owner => `Du får dette, fordi du er en del af ${owner}.`,
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type CampaignsRecipientLinks = {
  /** The short URL (with the delivery token) of a tracked link, or nothing to keep the link as written. */
  link: (url: string) => string | null | undefined
  /** The unsubscribe page with the token (the link in the footer and the SMS). */
  unsubscribeUrl: string | null
  /** The one-click unsubscribe route with the token (`List-Unsubscribe`). */
  oneClickUrl: string
  /** The subscriptions page or the notification settings page. */
  preferencesUrl: string | null
  /** The open pixel, only with `trackOpens`. */
  pixelUrl: string | null
}

/** The values of a managed message's variables for one recipient, already written in their language. */
export type CampaignsTemplateValues = Record<string, { text: string, type: 'text' | 'date' | 'url' }>

export type CampaignsMessageInput = {
  kind: CampaignKind
  content: CampaignContent
  /** The recipient's language. */
  locale: string
  /** The campaign's language, for texts missing in the recipient's. */
  fallbackLocale: string | null
  links: CampaignsRecipientLinks
  meta: Record<string, unknown>
  /** A managed message: its `{{variables}}` (unknown ones stay as written). */
  variables?: CampaignsTemplateValues
  /** A managed message: the owner's name, for the footer. */
  ownerName?: string | null
}

/** `text` with the variables filled in as plain text. */
const fill = (text: string, variables: CampaignsTemplateValues | undefined) =>
  variables ? renderCampaignTemplate(text, name => variables[name]?.text) : text

/** Private-use characters around a placeholder index: markdown and HTML escaping leave them alone. */
const PLACEHOLDER = /\uE000(\d+)\uE001/g

/**
 * The email body's markdown with its variables filled in: URLs as written (so they become links and tracked links),
 * every other value as a placeholder that is put back, HTML-escaped, after rendering, so a name never turns into markdown
 * or HTML.
 */
function emailMarkdown(text: string, variables: CampaignsTemplateValues | undefined): { markdown: string, values: string[] } {
  const values: string[] = []
  if (!variables) return { markdown: text, values }
  const markdown = renderCampaignTemplate(text, (name) => {
    const value = variables[name]
    if (!value) return undefined
    if (value.type === 'url') return value.text
    values.push(value.text)
    return `\uE000${values.length - 1}\uE001`
  })
  return { markdown, values }
}

const languageOf = (locale: string): 'en' | 'da' => /^da(?:[-_]|$)/i.test(locale) ? 'da' : 'en'

/** The email of one recipient (`to` is set by the caller): the `campaigns-message` template, with a plain HTML fallback. */
export function buildCampaignsEmail(input: CampaignsMessageInput): Omit<EmailNotification, 'to'> {
  const { locale, links, variables } = input
  const texts = footerTexts(input)
  const subject = fill(translate(input.content.email?.subject, locale, input.fallbackLocale ?? undefined), variables)
  const source = translate(input.content.email?.body, locale, input.fallbackLocale ?? undefined)
  const filled = emailMarkdown(source, variables)
  const markdown = rewriteCampaignLinks(filled.markdown, links.link)
  // Escapes everything, then allows bold, italics, links (http(s), paths, mailto) and paragraphs; then the values.
  const bodyHtml = renderMarkdown(markdown).replace(PLACEHOLDER, (_, index: string) => escapeHtml(filled.values[Number(index)] ?? ''))
  const plain = rewriteCampaignLinks(fill(source, variables), links.link)
  const footerLinks = [
    links.unsubscribeUrl ? `<a href="${escapeHtml(links.unsubscribeUrl)}">${escapeHtml(texts.unsubscribe)}</a>` : '',
    links.preferencesUrl ? `<a href="${escapeHtml(links.preferencesUrl)}">${escapeHtml(texts.preferences)}</a>` : '',
  ].filter(Boolean).join(' &middot; ')
  const pixel = links.pixelUrl ? `<img src="${escapeHtml(links.pixelUrl)}" width="1" height="1" alt="" style="display:block;border:0">` : ''
  return {
    subject,
    body: `${bodyHtml}<hr><p><small>${escapeHtml(texts.footer)}</small></p>${footerLinks ? `<p><small>${footerLinks}</small></p>` : ''}${pixel}`,
    text: [
      plain,
      texts.footer,
      links.unsubscribeUrl ? `${texts.unsubscribe}: ${links.unsubscribeUrl}` : '',
      links.preferencesUrl ? `${texts.preferences}: ${links.preferencesUrl}` : '',
    ].filter(Boolean).join('\n\n'),
    headers: campaignUnsubscribeHeaders(links.oneClickUrl),
    template: {
      name: 'campaigns-message',
      props: {
        subject,
        bodyHtml,
        footer: texts.footer,
        unsubscribeUrl: links.unsubscribeUrl,
        unsubscribeLabel: texts.unsubscribe,
        preferencesUrl: links.preferencesUrl,
        preferencesLabel: texts.preferences,
        pixelUrl: links.pixelUrl,
      },
      locale,
    },
    meta: input.meta,
  }
}

/** The footer texts: per kind, with the owner's name for a managed message. */
function footerTexts(input: CampaignsMessageInput): FooterTexts {
  const language = languageOf(input.locale)
  const texts = FOOTERS[input.kind][language]
  return input.ownerName ? { ...texts, footer: OWNER_FOOTERS[language](input.ownerName) } : texts
}

/** The SMS of one recipient: the text with its links rewritten, and a line with the unsubscribe page. */
export function buildCampaignsSms(input: CampaignsMessageInput): string {
  const texts = footerTexts(input)
  const body = rewriteCampaignLinks(fill(translate(input.content.sms?.body, input.locale, input.fallbackLocale ?? undefined), input.variables), input.links.link)
  return input.links.unsubscribeUrl ? `${body}\n\n${texts.smsStop}: ${input.links.unsubscribeUrl}` : body
}

/** The push notification of one recipient; its URL becomes the tracked short link when it is one. */
export function buildCampaignsPush(input: CampaignsMessageInput): { title: string, body: string, url?: string } {
  const push = input.content.push
  const target = push?.url ? fill(push.url, input.variables) : undefined
  const url = target ? (input.links.link(target) ?? target) : undefined
  return {
    title: fill(translate(push?.title, input.locale, input.fallbackLocale ?? undefined), input.variables),
    body: fill(translate(push?.body, input.locale, input.fallbackLocale ?? undefined), input.variables),
    ...(url ? { url } : {}),
  }
}
