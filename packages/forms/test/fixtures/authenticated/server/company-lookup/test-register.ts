import type { Company } from '../../../../../src/types'
import { companyCalls } from '../plugins/company-register'

// A host's own driver for `NO`, set by path in `companyLookup.drivers`: no network. `987654333` stands for a register
// that cannot be reached.
const register: Company[] = [
  { country: 'NO', number: '987654325', name: 'Eksempel Holding AS', address: 'Eksempelveien 50', postalCode: '4035', city: 'Stavanger', active: true },
]

export default defineCompanyLookupDriver({
  async lookup(number) {
    companyCalls.push(`NO:${number}`)
    if (number === '987654333') throw new Error('register down')
    return register.find(company => company.number === number) ?? null
  },
  async search(name) {
    companyCalls.push(`NO:name:${name}`)
    return register.filter(company => company.name.toLowerCase().startsWith(name.toLowerCase()))
  },
})
