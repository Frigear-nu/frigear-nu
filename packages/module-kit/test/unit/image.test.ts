import { describe, expect, it } from 'vitest'
import { IMAGE_EXTENSIONS, IMAGE_TYPES, imageSize, sniffImageType } from '../../src/runtime/utils/image'

// Only the headers `sniffImageType` and `imageSize` read: a PNG signature and IHDR, a JPEG frame header, a WebP VP8X chunk.
const pngHeader = (width: number, height: number) => {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)
  return bytes
}
const jpegHeader = (width: number, height: number) => new Uint8Array([
  0xFF, 0xD8,
  0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xFF, 0xC0, 0x00, 0x11, 0x08, height >> 8, height & 0xFF, width >> 8, width & 0xFF, 0x03, 0x01, 0x22, 0x00,
  0xFF, 0xD9,
])
const webpHeader = (width: number, height: number) => {
  const bytes = new Uint8Array(30)
  bytes.set(new TextEncoder().encode('RIFF'), 0)
  bytes.set(new TextEncoder().encode('WEBPVP8X'), 8)
  bytes.set([(width - 1) & 0xFF, ((width - 1) >> 8) & 0xFF, ((width - 1) >> 16) & 0xFF], 24)
  bytes.set([(height - 1) & 0xFF, ((height - 1) >> 8) & 0xFF, ((height - 1) >> 16) & 0xFF], 27)
  return bytes
}

describe('image sniffing', () => {
  it('knows PNG, JPEG and WebP by their bytes and reads their size', () => {
    expect(sniffImageType(pngHeader(40, 30))).toBe('image/png')
    expect(imageSize(pngHeader(40, 30))).toEqual({ width: 40, height: 30 })
    expect(sniffImageType(jpegHeader(64, 48))).toBe('image/jpeg')
    expect(imageSize(jpegHeader(64, 48))).toEqual({ width: 64, height: 48 })
    expect(sniffImageType(webpHeader(512, 512))).toBe('image/webp')
    expect(imageSize(webpHeader(512, 512))).toEqual({ width: 512, height: 512 })
  })

  it('refuses anything else and reads nothing from a truncated header', () => {
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull()
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull()
    expect(imageSize(pngHeader(4, 4).subarray(0, 12))).toBeNull()
  })

  it('has a file extension for every type', () => {
    expect(IMAGE_TYPES.map(type => IMAGE_EXTENSIONS[type])).toEqual(['png', 'jpg', 'webp'])
  })
})
