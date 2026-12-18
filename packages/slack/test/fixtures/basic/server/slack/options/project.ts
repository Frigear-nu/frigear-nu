const projects = ['Website', 'Warehouse', 'Volunteers']

export default defineSlackOptions({
  actionId: 'pick_project',
  ack({ payload }) {
    const query = payload.value.toLowerCase()
    return {
      options: projects
        .filter(name => name.toLowerCase().includes(query))
        .map(name => ({ text: { type: 'plain_text' as const, text: name }, value: name.toLowerCase() })),
    }
  },
})
