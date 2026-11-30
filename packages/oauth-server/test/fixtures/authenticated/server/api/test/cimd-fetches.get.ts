// Test only: the Client ID Metadata Document fetches `server/plugins/cimd.ts` answered.
export default defineEventHandler(() => ({ fetches: (globalThis as Record<string, unknown>).__cimdFetches ?? [] }))
