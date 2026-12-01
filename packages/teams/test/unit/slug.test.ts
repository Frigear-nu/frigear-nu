import { describe, expect, it } from 'vitest'
import { RESERVED_TEAM_SLUGS, TEAM_IMAGE_FILE_PATTERN, TEAM_SLUG_PATTERN, isReservedTeamSlug, slugifyTeamName } from '../../src/runtime/utils/slug'
import { teamSlug } from '../../src/runtime/server/utils/teams-schemas'

describe('team slugs', () => {
  it('accepts lowercase words joined by single dashes', () => {
    for (const slug of ['bar', 'bar-1', 'first-aid-team', '2027']) expect(TEAM_SLUG_PATTERN.test(slug), slug).toBe(true)
    for (const slug of ['Bar', 'bar--1', '-bar', 'bar-', 'bar_1', 'bår', '']) expect(TEAM_SLUG_PATTERN.test(slug), slug).toBe(false)
  })

  it('reserves the static segments of the teams API', () => {
    for (const slug of ['me', 'public', 'images']) {
      expect(RESERVED_TEAM_SLUGS).toContain(slug)
      expect(isReservedTeamSlug(slug)).toBe(true)
      expect(teamSlug.safeParse(slug).success).toBe(false)
    }
    expect(teamSlug.safeParse('bar-team').success).toBe(true)
  })

  it('suggests a slug from a name, Danish letters spelled out', () => {
    expect(slugifyTeamName('Øl-bar på Ærø')).toBe('oel-bar-paa-aeroe')
    expect(slugifyTeamName('  Crème Brûlée!  ')).toBe('creme-brulee')
    expect(slugifyTeamName('x'.repeat(200)).length).toBe(128)
  })

  it('matches only the file names of uploaded images', () => {
    expect(TEAM_IMAGE_FILE_PATTERN.test('image-ab12cd.png')).toBe(true)
    expect(TEAM_IMAGE_FILE_PATTERN.test('../image-ab12cd.png')).toBe(false)
    expect(TEAM_IMAGE_FILE_PATTERN.test('image-ab12cd.svg')).toBe(false)
  })
})
