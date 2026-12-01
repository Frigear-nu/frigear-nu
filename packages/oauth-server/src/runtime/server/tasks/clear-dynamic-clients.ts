// Deletes dynamic OAuth clients (CIMD, DCR) that were never used or are idle (`dynamicClients.unusedTtl` / `.idleTtl`).
export default defineTask({
  meta: {
    name: 'oauth-server:clear-dynamic-clients',
    description: 'Delete dynamic OAuth clients (CIMD, DCR) that were never used or are idle.',
  },
  async run() {
    return { result: await clearOAuthDynamicClients() }
  },
})
