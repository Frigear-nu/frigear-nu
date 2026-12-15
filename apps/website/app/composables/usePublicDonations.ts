import { donationsApi, type PublicDonation } from '#shared/donations'

export function usePublicDonations() {
  return useFetch<PublicDonation[]>(donationsApi.public, {
    // The home page may be prerendered. Fetch current totals when the visitor opens the site.
    server: false,
    lazy: true,
    dedupe: 'defer',
  })
}
