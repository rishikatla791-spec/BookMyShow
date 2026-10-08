export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Restarts a one-shot CSS animation class on an element (poke, blink). */
export function replayClass(el: Element | null, cls: string) {
  if (!el || prefersReducedMotion()) return
  el.classList.remove(cls)
  void (el as HTMLElement).getBoundingClientRect() // reflow so the animation starts again
  el.classList.add(cls)
}
