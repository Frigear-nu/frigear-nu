import { z } from 'zod/v4'

export const WebsiteSeoSchema = z.object({
  /** Overrides `title` in `<title>` and social cards (the page header keeps using `title`). */
  title: z.string().optional(),
  description: z.string().optional(),
  /** Social/OG image, absolute or site-relative. */
  image: z.string().optional(),
  /** Optional section label on the generated social card. */
  section: z.string().optional(),
  /** Ask search engines not to index this page. */
  noindex: z.boolean().optional(),
})

export const WebsitePageSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  seo: WebsiteSeoSchema.optional(),
  /** Wrap the rendered body in a `UContainer` (for plain prose pages such as legal). */
  container: z.boolean().optional(),
  /** The version of a document people accept (the terms of `@frigear-nu/users`' `users.terms`): bump it when the text changes. */
  version: z.string().optional(),
  pageHeader: z.object({
    title: z.string().optional(),
    description: z.string().optional(),
  }).optional(),
})
