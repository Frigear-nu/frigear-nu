# @frigear-nu/website

The new website, that is taking over from [nuxt-frigear-nu](https://github.com/frigear-nu/nuxt-frigear-nu).

## NOTE

Make sure you run `pnpm` commands from the repo root as it mentions in the roo repo README!

## Link the general assembly event

Use the slug `general-assembly-<year>` for the event. Publishing it adds the registration link to the general assembly info page.
Add the following to both languages of the event body, using the meeting year, to link to the funding applications and board candidates.

```md
::general-assembly-links{year="2027"}
::
```

