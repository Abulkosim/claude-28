import { ToggleGroup as G } from "radix-ui";
import { cn } from "./cn";

interface Props<V extends string> {
  value: V;
  onChange: (value: V) => void;
  options: { value: V; label: string }[];
  label: string;
  className?: string;
  /** One under the other on a phone, for labels too long to share a line. */
  stack?: boolean;
}

/** One of a few. Always has a value: pressing the chosen one again does nothing. */
export function Segmented<V extends string>({ value, onChange, options, label, className, stack }: Props<V>) {
  return (
    <G.Root type="single" value={value} aria-label={label} onValueChange={(v) => v && onChange(v as V)} className={cn("inline-flex h-10 items-stretch rounded-control bg-ink/8 p-[3px]", stack && "max-sm:h-auto max-sm:flex-col", className)}>
      {options.map((o) => (
        <G.Item
          key={o.value}
          value={o.value}
          className={cn("min-w-10 whitespace-nowrap rounded-inner px-3 text-sm font-medium text-quiet transition-colors duration-150 hover:text-ink data-[state=on]:bg-lift data-[state=on]:text-ink night:data-[state=on]:bg-ink/16", stack && "max-sm:min-h-10 max-sm:text-left")}
        >
          {o.label}
        </G.Item>
      ))}
    </G.Root>
  );
}
