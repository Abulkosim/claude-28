/** Settings kept in this browser. Storage can be missing or blocked, and that must never break the page. */
export function recall<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`qadam.${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(`qadam.${key}`, JSON.stringify(value));
  } catch {
    /* private window, blocked storage: the choice lasts until the page closes */
  }
}
