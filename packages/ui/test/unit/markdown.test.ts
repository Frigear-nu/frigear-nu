import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../../src/runtime/markdown'

describe('renderMarkdown', () => {
  it('wraps paragraphs in <p> by default', () => {
    expect(renderMarkdown('one\n\ntwo')).toBe('<p>one</p><p>two</p>')
  })

  it('drops the <p> wrapper in inline mode', () => {
    expect(renderMarkdown('one\n\ntwo', { inline: true })).toBe('one<br><br>two')
    expect(renderMarkdown('**a**\nb', { inline: true })).toBe('<strong>a</strong><br>b')
  })

  it('keeps escaping and link rules in inline mode', () => {
    const html = renderMarkdown('<img src=x onerror=1> [ok](https://a.dk) [mail](mailto:a@b.dk) [here](/terms) [bad](javascript:alert(1)) [proto](//evil.dk)', { inline: true })
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
    expect(html).toContain('<a href="https://a.dk" target="_blank" rel="noopener" class="underline">ok</a>')
    expect(html).toContain('href="mailto:a@b.dk"')
    expect(html).toContain('href="/terms"')
    expect(html).not.toContain('href="javascript:')
    expect(html).not.toContain('href="//evil.dk"')
    expect(html).not.toContain('<p>')
  })
})
