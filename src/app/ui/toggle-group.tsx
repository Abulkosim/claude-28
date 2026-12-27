import { ToggleGroup as G } from "radix-ui";
import { cn } from "./cn";

interface Props<V extends string> {
  value: V;
  onChange: (value: V) => void;
  options: { value: V; label: string }[];
  label: string;
  className?: string;
  /** The one that decides what the floor shows. */
  large?: boolean;
}

/** One of a few, as words: the chosen one in ink over a band. Always has a value, so pressing it again does nothing. */
export function Segmented<V extends string>({ value, onChange, options, label, className, large }: Props<V>) {
  return (
    <G.Root type="single" value={value} aria-label={label} onValueChange={(v) => v && onChange(v as V)} className={cn("flex flex-wrap", large ? "gap-x-5 sm:gap-x-7" : "gap-x-5", className)}>
      {options.map((o) => (
        <G.Item
          key={o.value}
          value={o.value}
          className={cn(
            "relative whitespace-nowrap text-quiet transition-colors duration-150 after:absolute after:inset-x-0 after:h-[3px] after:transition-colors after:duration-150 hover:text-ink data-[state=on]:text-ink data-[state=on]:after:bg-ink",
            large ? "h-11 text-lg font-medium after:bottom-0" : "h-9 text-sm font-medium after:bottom-0.5 pointer-coarse:h-11",
          )}
        >
          {o.label}
        </G.Item>
      ))}
    </G.Root>
  );
}
