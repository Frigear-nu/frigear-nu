// The seed engine's refusals as API errors, for the demo data routes. Apart from `seed.ts` so it imports no Nitro
// virtual module (`#seeds`) and can be unit tested.
import { isError } from 'h3'
import { apiError } from '@frigear-nu/module-kit/server'

const withoutPrefix = (message: string) => message.replace(/^\[[^\]]+\] seed: /, '')

/**
 * The engine's refusals as API errors: rows of another seed number, or app ids near the reserved range (409 with the
 * engine's code, `seed_foreign_rows` / `seed_id_range`), and a plan that breaks a rule (500 `seed_invalid`, the
 * problems in `data.errors`). API errors (403 `seed_refused`, 404 `seed_step_not_found`) and anything else pass through.
 */
export function toAdminSeedError(error: unknown): unknown {
  if (isError(error)) return error
  const failure = error as { name?: unknown, code?: unknown, message?: unknown, errors?: unknown } | undefined
  if (failure?.name === 'SeedRefusedError') {
    const message = typeof failure.message === 'string' ? withoutPrefix(failure.message) : 'Seeding was refused.'
    return apiError(409, typeof failure.code === 'string' ? failure.code : 'seed_conflict', message)
  }
  if (failure?.name === 'SeedValidationError') {
    const errors = Array.isArray(failure.errors) ? failure.errors.map(String) : []
    return apiError(500, 'seed_invalid', 'The demo data does not pass its own checks; a seed has a bug.', { errors })
  }
  return error
}

/** Runs `fn`, turning the engine's refusals into API errors (`toAdminSeedError`). */
export async function withAdminSeedErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  }
  catch (error) {
    throw toAdminSeedError(error)
  }
}
