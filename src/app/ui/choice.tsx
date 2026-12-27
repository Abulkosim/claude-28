import { Check } from "lucide-react";
import { Checkbox as C, RadioGroup as R } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

const box = "mt-px grid size-[18px] shrink-0 place-items-center border border-ink/45 bg-lift transition-colors duration-150 group-hover:border-ink data-[state=checked]:border-ink";
const row = "group flex min-h-9 cursor-pointer items-start gap-3 py-2 text-sm pointer-coarse:min-h-11 pointer-coarse:py-3";

/** One of a few, each with a line that explains it. */
export function Radios<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; note?: string; more?: ReactNode }[] }) {
  return (
    <R.Root aria-label={label} value={value} onValueChange={(v) => onChange(v as T)} className="grid">
      {options.map((o) => (
        <div key={o.value} className="border-b border-rule last:border-b-0">
          <label className={row}>
            <R.Item value={o.value} className={cn(box, "rounded-full")}>
              <R.Indicator className="size-2.5 rounded-full bg-ink" />
            </R.Item>
            <span className="min-w-0">
              {o.label}
              {o.note && <span className="block text-xs text-quiet">{o.note}</span>}
            </span>
          </label>
          {o.value === value && o.more && <div className="pb-3 pl-[30px]">{o.more}</div>}
        </div>
      ))}
    </R.Root>
  );
}

export function Checkbox({ children, ...p }: ComponentProps<typeof C.Root>) {
  return (
    <label className={row}>
      <C.Root {...p} className={cn(box, "rounded-inner data-[state=checked]:bg-ink")}>
        <C.Indicator className="text-floor [&_svg]:size-3.5">
          <Check strokeWidth={3} />
        </C.Indicator>
      </C.Root>
      <span className="flex min-w-0 grow items-baseline justify-between gap-3">{children}</span>
    </label>
  );
}
