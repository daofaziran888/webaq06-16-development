const common = new Set(['P', 'STRONG', 'EM', 'BR'])
const review = new Set([...common, 'UL', 'OL', 'LI', 'BLOCKQUOTE'])
// 只在内部复核（内阅）中出现的结构。公开副本必须整段略去，不能把其中的文字
// 展平成公开正文，否则离线准备包里的内阅步骤会随签发件一起带出去。
const reviewOnly = new Set(['UL', 'OL', 'LI', 'BLOCKQUOTE'])
const discard = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT'])

export type Audience = 'review' | 'public'

export function reportContent(markup: string, audience: Audience): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = markup
  const allowed = audience === 'public' ? common : review
  const result = document.createDocumentFragment()

  function append(source: Node, destination: Node) {
    if (source.nodeType === Node.TEXT_NODE) {
      destination.appendChild(document.createTextNode(source.textContent ?? ''))
      return
    }
    if (!(source instanceof Element)) return
    if (source.namespaceURI !== 'http://www.w3.org/1999/xhtml' || discard.has(source.tagName)) return
    // 公开副本直接舍弃内阅专用结构（含其全部内容），避免内阅步骤被展平带出。
    if (audience === 'public' && reviewOnly.has(source.tagName)) return
    const target = allowed.has(source.tagName) ? document.createElement(source.tagName.toLowerCase()) : destination
    if (target !== destination) destination.appendChild(target)
    for (const child of source.childNodes) append(child, target)
  }

  for (const child of template.content.childNodes) append(child, result)
  return result
}

export function hasReportContent(markup: string, audience: Audience): boolean {
  return Boolean(reportContent(markup, audience).textContent?.trim())
}
