import type { CompanyLookupDriver } from '../../../types'

/**
 * Types a company register driver for `companyLookup.drivers` (a module whose default export is the driver). The
 * module caches its answers and turns thrown errors into a 502, so the driver only maps the register's answer.
 * Kept apart from `company-lookup.ts`, which imports the drivers, so a driver file never imports it back.
 */
export const defineCompanyLookupDriver = (driver: CompanyLookupDriver): CompanyLookupDriver => driver
