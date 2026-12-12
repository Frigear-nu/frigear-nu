# @frigear-nu/website

The new website, that is taking over from [nuxt-frigear-nu](https://github.com/frigear-nu/nuxt-frigear-nu).

## NOTE

Make sure you run `pnpm` commands from the repo root as it mentions in the roo repo README!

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
