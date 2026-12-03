import { schema } from '@nuxthub/db'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import { formsSeedServices, seedFormsCleanup } from '../seed'

/**
 * Forms writes no rows of its own: it gives other seeds `ctx.services.forms` (answers, the sample form, row
 * builders). Seeds that write forms (crew) list `schema.forms` and `schema.formSubmissions` in their own `tables` and
 * `seedFormsCleanup(schema)` in their `cleanup.also`. Listing the tables here too removes any seeded form when the
 * forms step is removed. `form_secrets` needs runtime crypto, and tokens, passwords and files have nothing to show
 * without a real secret or blob, so they are never seeded.
 */
export default defineSeed({
  name: 'forms',
  tables: [schema.forms, schema.formSubmissions],
  skip: ['form_submission_files', 'form_access_tokens', 'form_access', 'form_secrets'],
  services: () => ({ ...formsSeedServices() }),
  cleanup: { also: seedFormsCleanup(schema) },
  plan() {},
})
