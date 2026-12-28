import { useState } from "react";
import { save } from "../export";
import { framed } from "../frame";
import { useT } from "../i18n";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";

/** A list to take away, as a file. Where the page can't give one, it is copied, and the line says so. */
export function Download({ label, fileName, rows, className }: { label: string; fileName: string; rows: () => (string | number)[][]; className?: string }) {
  const { t, lang } = useT();
  const [said, setSaid] = useState<"copied" | "blocked" | null>(null);
  const get = async () => {
    const how = await save(rows(), fileName, lang, framed);
    setSaid(how === "saved" ? null : how);
  };
  return (
    <p className={cn("text-sm text-quiet", className)}>
      <Button variant="text" className="font-normal" onClick={() => void get()}>
        {label}
      </Button>
      <span role="status">{said && <span className="ml-3">{t.lists[said]}</span>}</span>
    </p>
  );
}
