import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { getStaticFiles, staticFile } from 'remotion'
import { editClip } from './manifest'
import type { CameraKey, CutKey, ManifestEntry, NoteKey, PathKey, Segment, SpotKey } from './manifest'
import { CLIP_IDS, CLIP_PATHS } from './timeline'
import type { ClipId } from './timeline'

export type { CameraKey, NoteKey, NotePlace, PathKey, Segment, SpotKey } from './manifest'

export type Manifest = Partial<Record<string, ManifestEntry>>

export type ClipInfo = {
  id: ClipId
  path: string
  /** Set when the clip file exists and the manifest lists it. Times are frames of the edited clip (page loads cut out); `segments` say which recorded frames play when. */
  video?: { src: string, durationInFrames: number, camera: CameraKey[], paths: PathKey[], notes: NoteKey[], spots: SpotKey[], segments: Segment[] }
}

export type ShowoffProps = {
  clips: ClipInfo[]
  musicSrc: string | null
}

const isCameraKey = (value: unknown): value is CameraKey => {
  if (!value || typeof value !== 'object') return false
  const f = value as Record<string, unknown>
  return ['t', 'x', 'y', 'z'].every(key => typeof f[key] === 'number')
}

const isNoteKey = (value: unknown): value is NoteKey => {
  if (!value || typeof value !== 'object') return false
  const f = value as Record<string, unknown>
  return ['t', 'until', 'x', 'y'].every(key => typeof f[key] === 'number') && typeof f.text === 'string'
}

const isSpotKey = (value: unknown): value is SpotKey => {
  if (!value || typeof value !== 'object') return false
  const f = value as Record<string, unknown>
  return ['t', 'x', 'y', 'w', 'h'].every(key => typeof f[key] === 'number')
}

const isCutKey = (value: unknown): value is CutKey => {
  if (!value || typeof value !== 'object') return false
  const f = value as Record<string, unknown>
  return typeof f.from === 'number' && typeof f.to === 'number' && f.to >= f.from
}

const isPathKey = (value: unknown): value is PathKey => {
  if (!value || typeof value !== 'object') return false
  const f = value as Record<string, unknown>
  return typeof f.t === 'number' && typeof f.path === 'string'
}

/** Zooms below this are dropped: a small zoom reads as a wobble, not as a close-up. */
const MIN_ZOOM = 1.35
/** A zoom-out shorter than this between two close-ups is skipped: the camera pans across instead. */
const MIN_WIDE = 90

/**
 * Keeps the camera calm: wide unless a scene asks for a real close-up, never the same move twice in a row, and no
 * quick out-and-back-in between two close-ups.
 */
const calmCamera = (keys: CameraKey[]): CameraKey[] => {
  const flat = keys.map(key => (key.z < MIN_ZOOM ? { t: key.t, x: 0.5, y: 0.5, z: 1 } : key))
  const calm: CameraKey[] = []
  flat.forEach((key, i) => {
    const prev = calm.at(-1)
    if (prev && prev.z === key.z && prev.x === key.x && prev.y === key.y) return
    const next = flat.slice(i + 1).find(other => other.z !== 1)
    if (key.z === 1 && prev && prev.z > 1 && next && next.t - key.t < MIN_WIDE) return
    calm.push(key)
  })
  return calm
}

const parseManifest = (raw: unknown): Manifest => {
  if (!raw || typeof raw !== 'object') return {}
  const manifest: Manifest = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const entry = value as Record<string, unknown>
    if (typeof entry.durationInFrames !== 'number' || entry.durationInFrames <= 0) continue
    manifest[id] = {
      durationInFrames: entry.durationInFrames,
      path: typeof entry.path === 'string' ? entry.path : undefined,
      camera: Array.isArray(entry.camera) ? entry.camera.filter(isCameraKey) : [],
      paths: Array.isArray(entry.paths) ? entry.paths.filter(isPathKey) : [],
      notes: Array.isArray(entry.notes) ? entry.notes.filter(isNoteKey) : [],
      spots: Array.isArray(entry.spots) ? entry.spots.filter(isSpotKey) : [],
      cuts: Array.isArray(entry.cuts) ? entry.cuts.filter(isCutKey) : [],
    }
  }
  return manifest
}

/**
 * Edits the page loads out of a clip: the kept pieces, and every track moved onto the edited timeline (a time inside a
 * cut lands on the cut point).
 */
const edit = (entry: ManifestEntry) => {
  const { segments, durationInFrames, toEdited } = editClip(entry.durationInFrames, entry.cuts)
  return {
    segments,
    durationInFrames,
    camera: calmCamera(entry.camera.map(key => ({ ...key, t: toEdited(key.t) }))),
    paths: entry.paths.map(key => ({ ...key, t: toEdited(key.t) })),
    notes: entry.notes.map(key => ({ ...key, t: toEdited(key.t), until: toEdited(key.until) })),
    spots: entry.spots.map(key => ({ ...key, t: toEdited(key.t) })),
  }
}

const loadManifest = async (): Promise<Manifest> => {
  try {
    const res = await fetch(staticFile('clips/manifest.json'))
    if (!res.ok) return {}
    return parseManifest(await res.json())
  }
  catch {
    return {}
  }
}

/** Resolves which clips exist, their lengths and focus, and the cut's music (falling back to music.mp3). */
export const resolveShowoffProps = async (music = 'music.mp3'): Promise<ShowoffProps> => {
  const manifest = await loadManifest()
  const files = new Set(getStaticFiles().map(file => file.name))

  const clips = CLIP_IDS.map((id): ClipInfo => {
    const entry = manifest[id]
    const file = `clips/${id}.mp4`
    return {
      id,
      path: entry?.path ?? CLIP_PATHS[id],
      video: entry && files.has(file)
        ? { src: staticFile(file), ...edit(entry) }
        : undefined,
    }
  })

  const track = [music, 'music.mp3'].find(file => files.has(file))
  return { clips, musicSrc: track ? staticFile(track) : null }
}

const ClipsContext = createContext<ClipInfo[]>([])

export const ClipsProvider = ({ clips, children }: { clips: ClipInfo[], children: ReactNode }) => (
  <ClipsContext.Provider value={clips}>{children}</ClipsContext.Provider>
)

export const useClips = (): ClipInfo[] => useContext(ClipsContext)

export const useClip = (id: ClipId): ClipInfo => {
  const clips = useClips()
  return clips.find(clip => clip.id === id) ?? { id, path: CLIP_PATHS[id] }
}
