import { Slider as S } from "radix-ui";
import { cn } from "./cn";

interface Props {
  value: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  min: number;
  max: number;
  step: number;
  label: string;
  /** What a screen reader says for the value. */
  text?: string;
  className?: string;
}

export function Slider({ value, onChange, onCommit, min, max, step, label, text, className }: Props) {
  return (
    <S.Root
      value={[value]}
      min={min}
      max={max}
      step={step}
      onValueChange={([v]) => onChange(v)}
      onValueCommit={([v]) => onCommit?.(v)}
      className={cn("group relative flex h-10 w-full touch-none select-none items-center", className)}
    >
      <S.Track className="relative h-[3px] grow bg-ink/18">
        <S.Range className="absolute h-full bg-ink" />
      </S.Track>
      <S.Thumb
        aria-label={label}
        aria-valuetext={text}
        className="block h-5 w-2.5 rounded-[3px] bg-ink transition-[width] duration-150 group-hover:w-3 before:absolute before:-inset-3"
      />
    </S.Root>
  );
}
