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

## Link the general assembly event

Use the slug `general-assembly-<year>` for the event. Publishing it adds the registration link to the general assembly info page.
Add the following to both languages of the event body, using the meeting year, to link to the funding applications and board candidates.

```md
::general-assembly-links{year="2027"}
::
```

