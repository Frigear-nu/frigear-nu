import type { HelpCenterOverviewDto } from '../../../../types'

// Everything the start page shows, in one answer: on a slow connection four requests cost four times the wait.
//   ?public=1   only what anonymous visitors read: no sign-in, the answer is the same for everyone and cacheable
// Each part is what its own route answers. Anonymous visitors, and tokens without `help-center:read`, see public
// categories and articles only, and no checklists.
export default defineEventHandler(async (event): Promise<HelpCenterOverviewDto> => {
  const query = await getValidatedQuery(event, helpOverviewQuery.parse)
  setResponseHeader(event, 'cache-control', query.public ? 'public, max-age=60, stale-while-revalidate=300' : 'private, no-store')
  const ctx = await helpCenterRequest(event, { public: query.public })
  const [categories, articles, faqs, checklists] = await Promise.all([
    helpCenterCategories(ctx),
    helpCenterArticles(ctx),
    helpCenterFaqs(ctx),
    loadViewerChecklists(ctx),
  ])
  return { categories, articles, faqs, checklists }
})
