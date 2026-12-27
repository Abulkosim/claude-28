import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { limited, parseNumber } from "../format";
import { useT } from "../i18n";
import { cn } from "./cn";

interface Props {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  label: string;
  unit?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
}

/** A number you can type, nudge with the arrow keys, or step with the buttons. Accepts a comma or a point. */
export function NumberField({ value, onChange, min, max, step, label, unit, id, className, disabled }: Props) {
  const { f, t } = useT();
  const show = (v: number) => f.plain(v);
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const clamp = (v: number) => limited(v, min, max).value;
  /** The limit that was hit. It is said while the number is typed, and stays after it was put right. */
  const [hit, setHit] = useState<"most" | "least" | null>(null);
  const typed = draft === null ? null : parseNumber(draft);
  const said = draft === null ? hit : typed === null ? null : limited(typed, min, max).hit;
  const limit = (v: number) => (unit ? `${show(v)}\u00a0${unit}` : show(v));

  useEffect(() => setDraft(null), [value]);

  const nudge = (dir: number) => {
    const from = draft === null ? value : (parseNumber(draft) ?? value);
    setDraft(null);
    setHit(null);
    onChange(clamp(from + dir * step));
  };
  const commit = () => {
    if (draft === null) return;
    const v = parseNumber(draft);
    setDraft(null);
    setHit(v === null ? null : limited(v, min, max).hit);
    if (v !== null) onChange(clamp(v));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      nudge(e.key === "ArrowUp" ? 1 : -1);
    } else if (e.key === "Enter") {
      commit();
    } else if (e.key === "Escape" && draft !== null) {
      e.stopPropagation();
      setDraft(null);
    }
  };

  const step_ = "grid w-9 shrink-0 place-items-center text-quiet transition-colors duration-150 hover:text-ink disabled:opacity-40 pointer-coarse:w-11 [&_svg]:size-4";
  return (
    <span className={cn("inline-grid gap-1", className)}>
    <span
      className={cn(
        "inline-flex h-10 items-stretch rounded-control border border-rule bg-lift transition-[border-color] duration-150 hover:border-ink/35 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ink has-[input:disabled]:opacity-40 pointer-coarse:h-11",
      )}
    >
      <button type="button" tabIndex={-1} className={step_} aria-label={t.ui.less(label)} disabled={disabled || value <= min} onClick={() => nudge(-1)}>
        <Minus />
      </button>
      <label className="flex min-w-0 grow cursor-text items-baseline justify-center gap-1 self-center text-sm">
        <input
          ref={input}
          id={id}
          type="text"
          inputMode="decimal"
          role="spinbutton"
          aria-label={unit ? `${label}, ${unit}` : label}
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          disabled={disabled}
          value={draft ?? show(value)}
          size={Math.max(2, (draft ?? show(value)).length)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setDraft(e.target.value);
            setHit(null);
          }}
          onBlur={commit}
          onKeyDown={onKey}
          className={cn("field-sizing-content min-w-[2ch] max-w-24 bg-transparent font-medium outline-none", unit ? "text-right" : "text-center")}
        />
        {unit && <span className="text-xs text-quiet">{unit}</span>}
      </label>
      <button type="button" tabIndex={-1} className={step_} aria-label={t.ui.more(label)} disabled={disabled || value >= max} onClick={() => nudge(1)}>
        <Plus />
      </button>
    </span>
    <span role="status" className={cn("text-right text-xs", !said && "sr-only")}>
      {said && t.ui[said](limit(said === "most" ? max : min))}
    </span>
    </span>
  );
}
