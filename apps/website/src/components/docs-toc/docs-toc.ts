/**
 * Marks the link of the section being read in each `[data-docs-toc]`
 * navigation: the last listed heading that has scrolled up to the top of the
 * viewport, just under the sticky header. Returns a cleanup function.
 */
export function initializeDocsToc(): () => void {
  const tocs = [...document.querySelectorAll<HTMLElement>('[data-docs-toc]')].map((toc) => {
    const links = [...toc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')]
    const entries = links.flatMap((link) => {
      const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)))
      return heading ? [{ link, heading }] : []
    })
    return { toc, entries }
  })

  if (tocs.every(({ entries }) => entries.length === 0)) return () => {}

  let frame = 0

  function update() {
    frame = 0
    const header = document.querySelector<HTMLElement>('.site-header')
    // A heading counts as reached a little before it touches the header.
    const line = (header?.offsetHeight ?? 0) + 24

    for (const { toc, entries } of tocs) {
      let current = entries[0]
      for (const entry of entries) {
        if (entry.heading.getBoundingClientRect().top <= line) current = entry
        else break
      }

      for (const { link } of entries) {
        if (link === current?.link) link.setAttribute('aria-current', 'location')
        else link.removeAttribute('aria-current')
      }

      // Keep the marked link visible inside a scrolling table of contents.
      if (current && toc.scrollHeight > toc.clientHeight) {
        const linkBox = current.link.getBoundingClientRect()
        const tocBox = toc.getBoundingClientRect()
        if (linkBox.top < tocBox.top || linkBox.bottom > tocBox.bottom) {
          toc.scrollTop += linkBox.top - tocBox.top - tocBox.height / 2
        }
      }
    }
  }

  function scheduleUpdate() {
    if (frame === 0) frame = requestAnimationFrame(update)
  }

  update()
  window.addEventListener('scroll', scheduleUpdate, { passive: true })
  window.addEventListener('resize', scheduleUpdate)

  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('scroll', scheduleUpdate)
    window.removeEventListener('resize', scheduleUpdate)
  }
}
