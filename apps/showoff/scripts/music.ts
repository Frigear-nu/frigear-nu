/**
 * Synthesises clean, modern background music for each cut, timed to its scenes: a plucked arpeggio over a soft pad in
 * the intro, a straight, understated pulse (sub bass, soft kick, offbeat hats) from the first clip, a fuller second half
 * of each 16-bar phrase with a four-on-the-floor kick and a soft clap, a breakdown into the module grid, and a held chord
 * under the outro. No samples, no licence: everything is generated here.
 *
 *   pnpm showoff:music  →  public/music.mp3 (Showoff) and public/music-board.mp3 (ShowoffBoard)
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { BOARD_SCENES, FPS, SCENES } from '../src/timeline'

const SR = 44100
const BPM = 104
const BEAT = 60 / BPM
const BAR = BEAT * 4
const STEP = BEAT / 4
const TAU = Math.PI * 2

type Section = 'intro' | 'verse' | 'drop' | 'break' | 'outro'

const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** A plain loop in A minor: Am, F, C, G, one chord a bar, no jazz extensions. `voicing` is the pluck and pad chord. */
const CHORDS = [
  { root: 45, voicing: [57, 60, 64, 69] },
  { root: 41, voicing: [57, 60, 65, 69] },
  { root: 48, voicing: [55, 60, 64, 67] },
  { root: 43, voicing: [55, 59, 62, 67] },
]

const mulberry = (seed: number) => () => {
  seed |= 0
  seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Band-limited sawtooth (polyBLEP). */
const blep = (phase: number, inc: number) => {
  if (phase < inc) {
    const t = phase / inc
    return t + t - t * t - 1
  }
  if (phase > 1 - inc) {
    const t = (phase - 1) / inc
    return t * t + t + t + 1
  }
  return 0
}

class Track {
  readonly left: Float32Array
  readonly right: Float32Array
  readonly sendL: Float32Array
  readonly sendR: Float32Array
  /** Kick times, sorted; set before anything that ducks is rendered. */
  kicks: number[] = []
  readonly noise = mulberry(1977)

  constructor(readonly seconds: number) {
    const length = Math.ceil(seconds * SR)
    this.left = new Float32Array(length)
    this.right = new Float32Array(length)
    this.sendL = new Float32Array(length)
    this.sendR = new Float32Array(length)
  }

  get length() {
    return this.left.length
  }

  add(i: number, value: number, pan = 0, send = 0) {
    this.stereo(i, value * Math.min(1, 1 - pan), value * Math.min(1, 1 + pan), send)
  }

  stereo(i: number, l: number, r: number, send = 0) {
    if (i < 0 || i >= this.length) return
    this.left[i]! += l
    this.right[i]! += r
    if (send) {
      this.sendL[i]! += l * send
      this.sendR[i]! += r * send
    }
  }

  /** Kick-driven ducking for bass and pads, 0..1. */
  duck(i: number, depth: number) {
    const t = i / SR
    let lo = 0
    let hi = this.kicks.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.kicks[mid]! <= t) lo = mid + 1
      else hi = mid
    }
    const since = lo ? t - this.kicks[lo - 1]! : Infinity
    return 1 - depth * Math.exp(-since / 0.11)
  }

  kick(t: number, gain = 1) {
    const start = Math.round(t * SR)
    let phase = 0
    for (let n = 0; n < SR * 0.45; n++) {
      const s = n / SR
      const freq = 50 + 70 * Math.exp(-s / 0.025)
      phase += freq / SR
      const body = Math.sin(TAU * phase) * Math.exp(-s / 0.18)
      const click = 0
      this.add(start + n, Math.tanh((body + click) * 1.2) * 0.6 * gain)
    }
  }

  crash(t: number, gain = 1) {
    const start = Math.round(t * SR)
    let low = 0
    for (let n = 0; n < SR * 2.5; n++) {
      const white = this.noise() * 2 - 1
      low += 0.5 * (white - low)
      const value = (white - low) * Math.exp(-n / SR / 0.7) * 0.22 * gain
      this.add(start + n, value, n % 2 ? 0.3 : -0.3, 0.4)
    }
  }

  /** White noise swelling through a rising band-pass, ending at `end`. */
  riser(end: number, seconds: number, gain = 1) {
    const start = Math.round((end - seconds) * SR)
    const length = Math.round(seconds * SR)
    let low = 0
    let band = 0
    for (let n = 0; n < length; n++) {
      const p = n / length
      const f = 2 * Math.sin(Math.PI * Math.min(0.45, (300 + 7000 * p * p) / SR))
      const white = this.noise() * 2 - 1
      low += f * band
      band += f * (white - low - 0.5 * band)
      this.add(start + n, band * p * p * 0.3 * gain, Math.sin(p * 20) * 0.4, 0.3)
    }
  }

  /** Detuned saw chord, slow attack, ducked by the kick. */
  pad(t: number, seconds: number, notes: number[], gain: number, cutoff: (time: number) => number) {
    const start = Math.round(t * SR)
    const length = Math.round((seconds + 0.6) * SR)
    const voices = notes.flatMap(note => [-0.09, 0, 0.11].map(detune => ({ freq: midi(note + detune), phase: this.noise(), pan: detune * 6 })))
    let lowL = 0
    let lowR = 0
    for (let n = 0; n < length; n++) {
      const s = n / SR
      const env = Math.min(1, s / 0.25) * (s > seconds ? Math.exp(-(s - seconds) / 0.2) : 1)
      let l = 0
      let r = 0
      for (const voice of voices) {
        const inc = voice.freq / SR
        voice.phase = (voice.phase + inc) % 1
        const value = 2 * voice.phase - 1 - blep(voice.phase, inc)
        l += value * (1 - voice.pan)
        r += value * (1 + voice.pan)
      }
      const a = 1 - Math.exp(-TAU * cutoff(t + s) / SR)
      lowL += a * (l - lowL)
      lowR += a * (r - lowR)
      const level = env * gain * 0.05 * this.duck(start + n, 0.5)
      this.stereo(start + n, lowL * level, lowR * level, 0.3)
    }
  }

  /** A clean pluck: sine with a little second harmonic, a quick decay and a dotted-eighth echo. */
  pluck(t: number, note: number, gain: number, pan = 0) {
    const freq = midi(note)
    for (const [echo, level, side] of [[0, 1, pan], [0.75, 0.35, 0.45], [1.5, 0.12, -0.45]] as const) {
      const start = Math.round((t + echo * BEAT) * SR)
      for (let n = 0; n < SR * 0.9; n++) {
        const s = n / SR
        const env = Math.min(1, s / 0.004) * Math.exp(-s / 0.22)
        const tone = Math.sin(TAU * freq * s) + 0.25 * Math.sin(2 * TAU * freq * s) * Math.exp(-s / 0.06)
        this.add(start + n, tone * env * gain * level * 0.07, side, 0.3)
      }
    }
  }

  /** A round bass: sine plus a quiet octave, soft attack, gently ducked by the kick. */
  bass(t: number, seconds: number, note: number, gain: number) {
    const start = Math.round(t * SR)
    const freq = midi(note)
    for (let n = 0; n < seconds * SR; n++) {
      const s = n / SR
      const env = Math.min(1, s / 0.02) * Math.min(1, (seconds - s) / 0.05) * (0.7 + 0.3 * Math.exp(-s / 0.3))
      const x = Math.sin(TAU * freq * s) + 0.18 * Math.sin(2 * TAU * freq * s)
      this.add(start + n, Math.tanh(x * 1.2) * env * gain * 0.3 * this.duck(start + n, 0.35))
    }
  }

  /** A soft clap: three quick noise bursts, band-limited, with a short tail. */
  clap(t: number, gain = 1) {
    const start = Math.round(t * SR)
    let low = 0
    let lower = 0
    for (let n = 0; n < SR * 0.2; n++) {
      const s = n / SR
      const white = this.noise() * 2 - 1
      low += 0.35 * (white - low)
      lower += 0.06 * (white - lower)
      const burst = s < 0.03 ? Math.exp(-(s % 0.01) / 0.003) : Math.exp(-(s - 0.03) / 0.05)
      this.add(start + n, (low - lower) * burst * gain * 0.28, 0, 0.35)
    }
  }

  /** A shaker: band-limited noise with a soft swell. */
  shaker(t: number, gain = 1, pan = 0.25) {
    const start = Math.round(t * SR)
    let low = 0
    let lower = 0
    for (let n = 0; n < SR * 0.09; n++) {
      const s = n / SR
      const white = this.noise() * 2 - 1
      low += 0.6 * (white - low)
      lower += 0.15 * (white - lower)
      const env = Math.min(1, s / 0.015) * Math.exp(-s / 0.03)
      this.add(start + n, (low - lower) * env * gain * 0.09, pan)
    }
  }

  /** Schroeder reverb over the send buffers, mixed back in. */
  reverb() {
    const combs = [1557, 1617, 1491, 1422]
    const allpasses = [225, 556]
    for (const [send, out, spread] of [[this.sendL, this.left, 0], [this.sendR, this.right, 23]] as const) {
      const wet = new Float32Array(this.length)
      for (const size of combs) {
        const buffer = new Float32Array(size + spread)
        let index = 0
        let damp = 0
        for (let n = 0; n < this.length; n++) {
          const delayed = buffer[index]!
          damp += 0.3 * (delayed - damp)
          buffer[index] = send[n]! + damp * 0.84
          wet[n]! += delayed
          index = (index + 1) % buffer.length
        }
      }
      for (const size of allpasses) {
        const buffer = new Float32Array(size + spread)
        let index = 0
        for (let n = 0; n < this.length; n++) {
          const delayed = buffer[index]!
          const input = wet[n]!
          buffer[index] = input + delayed * 0.5
          wet[n] = delayed - input * 0.5
          index = (index + 1) % buffer.length
        }
      }
      for (let n = 0; n < this.length; n++) out[n]! += wet[n]! * 0.12
    }
  }

  master() {
    let peak = 0
    for (const channel of [this.left, this.right]) {
      let high = 0
      for (let n = 0; n < this.length; n++) {
        const x = channel[n]!
        high += 0.0005 * (x - high)
        channel[n] = Math.tanh((x - high) * 1.3)
        peak = Math.max(peak, Math.abs(channel[n]!))
      }
    }
    const gain = 0.62 / peak
    for (const channel of [this.left, this.right]) {
      for (let n = 0; n < this.length; n++) channel[n]! *= gain
    }
  }

  wav() {
    const data = Buffer.alloc(this.length * 4)
    for (let n = 0; n < this.length; n++) {
      data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, this.left[n]!)) * 32767), n * 4)
      data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, this.right[n]!)) * 32767), n * 4 + 2)
    }
    const header = Buffer.alloc(44)
    header.write('RIFF', 0)
    header.writeUInt32LE(36 + data.length, 4)
    header.write('WAVEfmt ', 8)
    header.writeUInt32LE(16, 16)
    header.writeUInt16LE(1, 20)
    header.writeUInt16LE(2, 22)
    header.writeUInt32LE(SR, 24)
    header.writeUInt32LE(SR * 4, 28)
    header.writeUInt16LE(4, 32)
    header.writeUInt16LE(16, 34)
    header.write('data', 36)
    header.writeUInt32LE(data.length, 40)
    return Buffer.concat([header, data])
  }
}

/** Which section each bar plays, from the cut's scene starts. Bar 0 lands on the first clip. */
const arrange = (scenes: Record<string, number>) => {
  const starts: Record<string, number> = {}
  let frame = 0
  for (const [key, frames] of Object.entries(scenes)) {
    starts[key] = frame / FPS
    frame += frames
  }
  const seconds = frame / FPS
  const drop = starts.public!
  const barOf = (time: number) => Math.round((time - drop) / BAR)
  const platform = barOf(starts.platform!)
  const outro = barOf(starts.outro!)
  const first = -Math.ceil(drop / BAR)
  const last = Math.ceil((seconds - drop) / BAR)

  const bars: { index: number, time: number, section: Section }[] = []
  for (let index = first; index < last; index++) {
    let section: Section
    if (index < 0) section = 'intro'
    else if (index >= outro) section = 'outro'
    else if (index >= platform) section = 'drop'
    else if (index >= platform - 2) section = 'break'
    else section = Math.floor(index / 8) % 2 ? 'drop' : 'verse'
    bars.push({ index, time: drop + index * BAR, section })
  }
  return { bars, seconds, drop }
}

/** Kick steps of a bar, in sixteenths: beats one and three in the verse, every beat in the drop. */
const kickSteps = (section: Section) => {
  if (section === 'verse') return [0, 8]
  if (section === 'drop') return [0, 4, 8, 12]
  return []
}

/** Arpeggio order over the four chord tones, one per eighth. */
const ARP = [0, 1, 2, 3, 2, 1, 2, 3]

const compose = (scenes: Record<string, number>) => {
  const { bars, seconds } = arrange(scenes)
  const track = new Track(seconds + 1)
  track.kicks = bars.flatMap(({ index, time, section }) => [
    ...kickSteps(section).map(step => time + step * STEP),
    ...(section === 'outro' && bars.find(bar => bar.section === 'outro')!.index === index ? [time] : []),
  ]).sort((a, b) => a - b)
  const introEnd = bars.find(bar => bar.section !== 'intro')!.time

  bars.forEach(({ index, time, section }, n) => {
    const chord = CHORDS[((index % 4) + 4) % 4]!
    const next = bars[n + 1]?.section
    const changes = next !== undefined && next !== section
    const at = (step: number) => time + step * STEP
    const arpeggio = (gain: number) => ARP.forEach((tone, k) => track.pluck(at(k * 2), chord.voicing[tone]!, gain, k % 2 ? 0.2 : -0.2))
    if (time + BAR < 0) return

    switch (section) {
      case 'intro':
        if (time >= 0) arpeggio(0.7)
        track.pad(Math.max(0, time), BAR, chord.voicing, 0.3, t => 350 + 700 * Math.min(1, t / introEnd))
        if (changes) track.riser(introEnd, BAR, 0.2)
        break
      case 'verse':
      case 'drop': {
        const full = section === 'drop'
        for (const step of kickSteps(section)) track.kick(at(step), 0.8)
        if (full) {
          track.clap(at(4), 0.8)
          track.clap(at(12), 0.8)
        }
        // Offbeat hats, straight; sixteenths in the drop.
        for (let step = 2; step < 16; step += 4) track.shaker(at(step), 0.8, 0.2)
        if (full) for (let step = 1; step < 16; step += 2) track.shaker(at(step), 0.3, -0.2)
        // Sub bass on every eighth, ducked by the kick.
        for (let step = 0; step < 16; step += 2) track.bass(at(step), STEP * 1.8, chord.root - 12, full ? 1 : 0.8)
        arpeggio(full ? 0.85 : 0.75)
        track.pad(time, BAR, chord.voicing, full ? 0.3 : 0.22, () => full ? 1000 : 750)
        if (index % 8 === 0) track.crash(time, 0.2)
        break
      }
      case 'break':
        arpeggio(0.7)
        track.pad(time, BAR, chord.voicing, 0.4, () => 800)
        if (changes) track.riser(time + BAR, BAR * 2, 0.25)
        break
      case 'outro':
        if (bars[n - 1]?.section !== 'outro') {
          track.kick(time, 0.8)
          track.bass(time, BAR * 1.2, CHORDS[0]!.root - 12, 1)
          track.pluck(time, CHORDS[0]!.voicing[3]!, 0.8)
          track.pad(time, seconds - time, CHORDS[0]!.voicing, 0.4, t => Math.max(350, 1200 - (t - time) * 200))
        }
        break
    }
  })

  track.reverb()
  track.master()
  return track
}

const publicDir = resolve(import.meta.dirname, '../public')
const work = join(tmpdir(), 'showoff-music')
mkdirSync(work, { recursive: true })

for (const [file, scenes] of [['music.mp3', SCENES], ['music-board.mp3', BOARD_SCENES]] as const) {
  const track = compose(scenes)
  const wav = join(work, `${file}.wav`)
  writeFileSync(wav, track.wav())
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '192k', join(publicDir, file)])
  console.log(`public/${file}: ${track.seconds.toFixed(1)} s`)
}
rmSync(work, { recursive: true, force: true })
