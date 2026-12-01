import type { PublicProjectSummaryDto } from '../../../../types'

// The public projects (public, with a slug), for anybody: no `authorize`, the answer is an allowlist.
export default defineEventHandler(async (): Promise<PublicProjectSummaryDto[]> => listPublicProjects())
