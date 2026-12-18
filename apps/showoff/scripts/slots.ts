/**
 * Prints each recorded clip's length once its page loads are edited out, next to its slot in timeline.ts, so the
 * slots can follow a re-recording.
 *
 *   pnpm showoff:slots
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { editClip } from '../src/manifest'
import type { ManifestEntry } from '../src/manifest'
import { ADMIN_CLIPS, BOARD_ADMIN_CLIPS, MEMBER_CLIPS, PUBLIC_CLIPS } from '../src/timeline'

const manifest = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/clips/manifest.json'), 'utf8')) as Record<string, ManifestEntry>
const slots = new Map([...PUBLIC_CLIPS, ...MEMBER_CLIPS, ...ADMIN_CLIPS, ...BOARD_ADMIN_CLIPS].map(clip => [clip.id, clip.frames]))

for (const [id, slot] of slots) {
  const entry = manifest[id]
  if (!entry) {
    console.log(`${id.padEnd(16)} not recorded`)
    continue
  }
  const edited = editClip(entry.durationInFrames, entry.cuts ?? []).durationInFrames
  console.log(`${id.padEnd(16)} edited ${String(edited).padStart(4)}  slot ${String(slot).padStart(4)}${edited === slot ? '' : '  ← differs'}`)
}
