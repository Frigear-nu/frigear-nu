import { z } from 'zod'

/**
 * Shown to the agent in tool descriptions and errors, so it can explain the limit to the user
 * instead of retrying or looking for a way around it.
 */
export const DELIVERY_NOTICE = 'Delivery settings (email recipients, webhooks) are intentionally not available through MCP: letting an agent change where answers are sent could be used to exfiltrate submissions. A person must change them in the admin UI. Do not try to work around this; tell the user to do it there.'

export const formDefinitionInput = z.record(z.string(), z.unknown())
  .describe(`The form definition (fields, steps, storage, access). Use get-form-definition on an existing form to see the shape. A field's "description" (under its label) and "help" (longer guidance behind an info icon) take inline Markdown: **bold**, _italic_ and [links](https://…). A text field can have "lookup": { "type": "company", "country": "DK", "fill": { "name", "address", "postalCode", "city" } } to check a company number in that country's register (DK: the Danish CVR, NO: the Norwegian Enhetsregisteret) and fill those other text fields (values are field keys); it only runs when the site enabled lookups for that country. Set "draft": false on a field with sensitive answers (bank details, ID numbers) to keep it out of the saved progress stored in the visitor's browser. Do not include "delivery". ${DELIVERY_NOTICE}`)

export const formSlug = z.string().min(1).max(100).describe('Lowercase letters, digits and dashes.')

export const deliveryRefusal = () => createError({
  statusCode: 400,
  statusMessage: `Delivery settings cannot be set through MCP. ${DELIVERY_NOTICE}`,
})
