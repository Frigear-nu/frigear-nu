// Shared data: no check, so a signed-out visitor gets it too.
export default async function news() {
  return [{ id: 'n1', title: 'Welcome' }]
}
