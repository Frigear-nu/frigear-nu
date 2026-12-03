// Test-only: the actions the `audit:recorded` hook heard, in order (see `server/plugins/recorded.ts`).
export default defineEventHandler(() => (globalThis as { __auditRecorded?: string[] }).__auditRecorded ?? [])
