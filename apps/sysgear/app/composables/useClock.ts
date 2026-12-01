let timer: ReturnType<typeof setInterval> | undefined

/** Now, as epoch ms, updated every 15 seconds while the app runs (unlock windows, "2 minutes ago"). */
export function useClock() {
  const now = useState('sysgear-clock', () => Date.now())
  if (import.meta.client && !timer) timer = setInterval(() => (now.value = Date.now()), 15_000)
  return readonly(now)
}
