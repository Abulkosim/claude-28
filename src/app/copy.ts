/** The two ways a page can copy. Replaced in tests. */
interface Ways {
  write: ((text: string) => Promise<void>) | undefined;
  byHand: (text: string) => boolean;
}

const browser = (): Ways => ({ write: navigator.clipboard?.writeText.bind(navigator.clipboard), byHand: selectAndCopy });

/** True only when the text is on the clipboard. */
export async function copyText(text: string, { write, byHand } = browser()): Promise<boolean> {
  try {
    if (write) {
      await write(text);
      return true;
    }
  } catch {
    // Framed pages and older browsers: the selection way.
  }
  try {
    return byHand(text);
  } catch {
    return false;
  }
}

/** `execCommand` can say yes and do nothing, so the copy event has to have come too. */
function selectAndCopy(text: string): boolean {
  let came = false;
  const heard = () => void (came = true);
  const was = document.activeElement;
  const el = document.createElement("textarea");
  el.value = text;
  el.style.cssText = "position:fixed;top:0;opacity:0";
  document.body.append(el);
  document.addEventListener("copy", heard);
  try {
    el.select();
    return document.execCommand("copy") && came;
  } finally {
    document.removeEventListener("copy", heard);
    el.remove();
    if (was instanceof HTMLElement) was.focus({ preventScroll: true });
  }
}
