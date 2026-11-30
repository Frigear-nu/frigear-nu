// Renders the icon and splash sources of @capacitor/assets from `assets/sysgear-mark.svg` (white on green):
// icon-only.png (1024, full bleed), icon-foreground.png (1024, the mark in the adaptive icon's safe zone),
// icon-background.png (1024, green), splash.png / splash-dark.png (2732). Run by `pnpm sysgear:assets`.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const dir = fileURLToPath(new URL('../assets/', import.meta.url))
const mark = await readFile(`${dir}sysgear-mark.svg`)
const green = '#00C16A'
const dark = '#0A5331'

const markAt = (size) => sharp(mark, { density: Math.ceil(72 * size / 1024) }).resize(size, size).png().toBuffer()
const square = (size, color) => sharp({ create: { width: size, height: size, channels: 4, background: color } })

// Full-bleed icon (iOS): the mark fills ~80% of the square.
await square(1024, green).composite([{ input: await markAt(820), gravity: 'centre' }]).png().toFile(`${dir}icon-only.png`)
// Adaptive icon (Android): the launcher crops to a circle or squircle; the mark stays in the inner 66%.
await square(1024, '#00000000').composite([{ input: await markAt(640), gravity: 'centre' }]).png().toFile(`${dir}icon-foreground.png`)
await square(1024, green).png().toFile(`${dir}icon-background.png`)
// Splash: the mark small in the middle.
await square(2732, green).composite([{ input: await markAt(900), gravity: 'centre' }]).png().toFile(`${dir}splash.png`)
await square(2732, dark).composite([{ input: await markAt(900), gravity: 'centre' }]).png().toFile(`${dir}splash-dark.png`)
console.log('rendered', dir)
