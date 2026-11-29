// The web links in a plain text reply, for shortening them before it goes out. Shared by the composer (which lists
// them) and the server (which swaps them), so both see the same links.

/** A candidate: `http://` or `https://` up to whitespace or a character that cannot end a link in running text. */
const LINK = /https?:\/\/[^\s<>"'`]+/gi
/** Punctuation that ends a sentence rather than the link: `See https://example.org/a.` */
const TRAILING = /[.,;:!?]+$/
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }

/** `url` without the sentence punctuation and closing brackets that belong to the text around it. */
function trimLink(url: string): string {
  let out = url
  for (;;) {
    const before = out
    out = out.replace(TRAILING, '')
    const last = out.at(-1)
    const open = last ? PAIRS[last] : undefined
    // `(https://example.org/a)` drops the `)`, `https://en.wikipedia.org/wiki/Foo_(bar)` keeps it.
    if (open && out.split(open).length - 1 < out.split(last!).length - 1) out = out.slice(0, -1)
    if (out === before) return out
  }
}

/** Calls `replace` for every link in `text`, in order, and puts back what it returns. */
function eachLink(text: string, replace: (url: string) => string): string {
  return text.replace(LINK, (match) => {
    const url = trimLink(match)
    return replace(url) + match.slice(url.length)
  })
}

/** The distinct `http(s)` links in `text`, in the order they first appear. */
export function findInboxLinks(text: string): string[] {
  const found = new Set<string>()
  eachLink(text, (url) => {
    found.add(url)
    return url
  })
  return [...found]
}

/** `text` with every link that `replacements` has a value for swapped for it; other links and text stay as they are. */
export function replaceInboxLinks(text: string, replacements: ReadonlyMap<string, string>): string {
  return eachLink(text, url => replacements.get(url) ?? url)
}
