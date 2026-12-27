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

/** Whether this tab last held a file of the person's own. The file itself is never kept. */
export function hadFile(): boolean {
  try {
    return sessionStorage.getItem("qadam.file") === "1";
  } catch {
    return false;
  }
}
export function setHadFile(v: boolean) {
  try {
    if (v) sessionStorage.setItem("qadam.file", "1");
    else sessionStorage.removeItem("qadam.file");
  } catch {
    /* blocked storage: nothing to say after a reload */
  }
}
