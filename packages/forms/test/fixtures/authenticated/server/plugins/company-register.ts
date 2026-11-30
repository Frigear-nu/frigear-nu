import type { Company } from '../../../../../src/types'

// Test-only company register for the `custom` driver of `DK`, answering through the hook: no network. Records what
// reached it (and what reached the `NO` driver, `server/company-lookup/test-register.ts`), so tests can check that a
// malformed number never does.
export const companyCalls: string[] = []

const register: Company[] = [
  { country: 'DK', number: '12345674', name: 'Example Holding ApS', address: 'Eksempelvej 12', postalCode: '0800', city: 'Høje Taastrup', active: true },
  { country: 'DK', number: '22222228', name: 'Example Ceased ApS', address: 'Lukketvej 1', postalCode: '8000', city: 'Aarhus C', active: false },
]

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('forms:company:lookup', (ctx) => {
    const { country, number, name } = ctx.query
    if (country !== 'DK') return
    companyCalls.push(`${country}:${number ?? `name:${name}`}`)
    const own = register.filter(company => company.country === country)
    ctx.results = number
      ? own.filter(company => company.number === number)
      : own.filter(company => company.name.toLowerCase().startsWith(name!.toLowerCase()))
  })
})
