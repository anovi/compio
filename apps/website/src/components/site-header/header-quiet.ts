/**
 * Keeps headers marked with `data-quiet-over` in their quiet tone while they
 * overlap the referenced section, and switches them to the default tone once
 * that section has scrolled out from under them. Returns a cleanup function.
 */
export function initializeHeaderQuiet(): () => void {
  const pairs = [...document.querySelectorAll<HTMLElement>('[data-quiet-over]')].flatMap((header) => {
    const section = document.getElementById(header.dataset.quietOver ?? '')
    return section ? [{ header, section }] : []
  })

  if (pairs.length === 0) return () => {}

  let frame = 0

  function update() {
    frame = 0
    for (const { header, section } of pairs) {
      const overSection = section.getBoundingClientRect().bottom > header.offsetHeight
      header.classList.toggle('site-header--quiet', overSection)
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
