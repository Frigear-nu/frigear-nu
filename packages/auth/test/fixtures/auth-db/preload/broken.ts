// A provider whose data source is down: the preload still answers with the others.
export default async function broken(): Promise<never> {
  throw new Error('database unavailable')
}
