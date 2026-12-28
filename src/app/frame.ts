/** The page runs inside another one. There printing and downloads can be blocked without a word. */
export const framed = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();
