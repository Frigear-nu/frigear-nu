# @frigear-nu/website

The new website, that is taking over from [nuxt-frigear-nu](https://github.com/frigear-nu/nuxt-frigear-nu).

## NOTE

Run `pnpm` commands from the repository root.

## Production email verification

1. Use the runtime email driver configured for production. The development default is `log`. On a message delivered
   to an internal test inbox, check that the From display name is `No-reply` and that the Reply-To header, when set,
   points to the intended inbox.
2. Read the received message's `Authentication-Results` header. Check SPF against the envelope sender, DKIM against
   the signing domain and selector in `DKIM-Signature`, and DMARC against the visible From domain. Compare those
   values with the provider's DNS records. For the `frigear.nu` sender and the Resend selector, the public lookups are:

   ```sh
   dig +short TXT send.frigear.nu
   dig +short TXT resend._domainkey.frigear.nu
   dig +short TXT _dmarc.frigear.nu
   ```

3. Use internal test accounts and inboxes to exercise each enabled email flow in Danish and English. Check the
   subject, HTML and plain text, links, sender and reply-to. Run
   `pnpm --filter @frigear-nu/email-templates test` locally to check the built-in templates without sending mail.
4. Once the app's replacement messages are live and verified, turn off the corresponding Stripe renewal,
   failed-payment and expiring-card notices. Keep Stripe receipts and invoices enabled.

## Donations on public pages

Share `/donations` or `/en/donations` to open the donations modal on the corresponding home page.
On Markdown pages, add `:donations-total` for the total and a link to the modal or
add the following block for the list of recipients and their donations.

```mdc
::donation-recipients
::
```

## Managing donation records

Open **Manage → Donations** in the admin area. Donations are hidden unless you make them public. The public listing
includes an operation only if its own page is public, and staff notes stay in the admin area.

For historical records, use **Import donations** and download the CSV template. Export it as UTF-8 CSV with a comma or
semicolon delimiter. Only `recipientName`, `amountDkk` and `donatedOn` are required. Use plain DKK amounts such as
`1500.50` (or `1500,50` in a semicolon-delimited file) and dates in `YYYY-MM-DD` format. Set `public` to `true` for
rows that should appear immediately. An empty value is hidden. To link a row to an operation, enter the operation's ID.
The import validates the file before writing. Retrying an unchanged file skips rows already imported.
