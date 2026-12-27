/** A jump the eye can follow: at most 250 ms, however far. With reduced motion it is instant. */
export function quickScroll(to: number, then?: () => void) {
  const from = scrollY;
  const end = Math.max(0, Math.min(to, document.documentElement.scrollHeight - innerHeight));
  if (Math.abs(end - from) < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scrollTo(0, end);
    then?.();
    return;
  }
  const began = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, Math.max(0, now - began) / 220);
    scrollTo(0, from + (end - from) * (1 - (1 - k) ** 3));
    if (k < 1) requestAnimationFrame(step);
    else then?.();
  };
  requestAnimationFrame(step);
}

export const pageTop = (el: Element) => el.getBoundingClientRect().top + scrollY;

/** The least scrolling that shows the plan, its line and the replay bar. The drawing starts once they are there. */
export function showFloor(then?: () => void) {
  const el = document.getElementById("floor");
  const bar = document.getElementById("replay");
  if (!el || !bar) return then?.();
  const top = pageTop(el) - 12;
  const bottom = pageTop(bar) + bar.offsetHeight + 12 - innerHeight;
  if (scrollY <= top && scrollY >= bottom) return then?.();
  quickScroll(Math.min(top, scrollY > top ? Math.max(0, bottom) : scrollY), then);
}
