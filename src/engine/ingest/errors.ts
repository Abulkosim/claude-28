export type ReadErrorCode = "empty" | "pdf" | "binary" | "old-excel" | "no-rows" | "no-header" | "zip";

/** A file we can't read as a table. The app turns `code` into a sentence. */
export class ReadError extends Error {
  code: ReadErrorCode;
  detail?: string;
  constructor(code: ReadErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ReadError";
    this.code = code;
    this.detail = detail;
  }
}
