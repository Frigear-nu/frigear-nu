import type { Company, CompanyLookupDriver } from '../../../../types'

// Brønnøysundregistrene's Enhetsregisteret: a free, keyless JSON API over the Norwegian register of legal entities;
// the built-in driver for `NO` (docs: https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html).

const BASE_URL = 'https://data.brreg.no/enhetsregisteret/api/enheter'
const SEARCH_LIMIT = 10
const TIMEOUT = 8000

type BrregAddress = {
  /** Street lines. */
  adresse?: string[] | null
  postnummer?: string | null
  poststed?: string | null
}

/** The fields of an Enhetsregisteret entity this driver reads; the API returns more. */
export type BrregEntity = {
  organisasjonsnummer: string
  navn: string
  /** The business address; entities without one have only a postal address. */
  forretningsadresse?: BrregAddress | null
  postadresse?: BrregAddress | null
  konkurs?: boolean | null
  underAvvikling?: boolean | null
  underTvangsavviklingEllerTvangsopplosning?: boolean | null
  /** `YYYY-MM-DD` once the entity was deleted from the register. */
  slettedato?: string | null
}

const statusOf = (error: unknown) => (error as { statusCode?: number } | null)?.statusCode

/** Maps an Enhetsregisteret entity to the shared result: the business address, else the postal one. */
export function mapBrregEntity(entity: BrregEntity): Company {
  const address = entity.forretningsadresse ?? entity.postadresse ?? {}
  return {
    country: 'NO',
    number: entity.organisasjonsnummer,
    name: entity.navn?.trim() ?? '',
    address: (address.adresse ?? []).map(line => line?.trim()).filter(Boolean).join(', '),
    postalCode: address.postnummer?.trim() ?? '',
    city: address.poststed?.trim() ?? '',
    active: !entity.slettedato && !entity.konkurs && !entity.underAvvikling
      && !entity.underTvangsavviklingEllerTvangsopplosning,
  }
}

/** One entity by its 9-digit organisasjonsnummer; `null` when the register has none. A deleted one is not active. */
export async function brregLookup(number: string): Promise<Company | null> {
  try {
    const entity = await $fetch<BrregEntity>(`${BASE_URL}/${encodeURIComponent(number)}`, { timeout: TIMEOUT })
    return entity?.organisasjonsnummer ? mapBrregEntity(entity) : null
  }
  catch (error) {
    const status = statusOf(error)
    // 410: deleted from the register; the body still describes the entity.
    const deleted = status === 410 ? (error as { data?: BrregEntity }).data : undefined
    if (deleted?.organisasjonsnummer) return mapBrregEntity({ ...deleted, slettedato: deleted.slettedato ?? 'deleted' })
    if (status === 404 || status === 410) return null
    throw error
  }
}

/** Entities whose name matches `name`, at most ten. */
export async function brregSearch(name: string): Promise<Company[]> {
  const page = await $fetch<{ _embedded?: { enheter?: BrregEntity[] } }>(BASE_URL, {
    query: { navn: name, size: SEARCH_LIMIT },
    timeout: TIMEOUT,
  })
  return (page?._embedded?.enheter ?? []).slice(0, SEARCH_LIMIT).map(mapBrregEntity)
}

export const brregDriver: CompanyLookupDriver = { lookup: brregLookup, search: brregSearch }
