const assemblyYear = new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: 'Europe/Copenhagen' })

export function generalAssemblyYear(date: Date | string) {
  return assemblyYear.format(new Date(date))
}

export function findGeneralAssemblyEvent<T extends { slug: string, startsAt: string }>(events: readonly T[]) {
  return events.find(({ slug, startsAt }) => slug === 'general-assembly' || slug === `general-assembly-${generalAssemblyYear(startsAt)}`)
}
