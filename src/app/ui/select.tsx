import { Check, ChevronDown } from "lucide-react";
import { Select as S } from "radix-ui";
import { cn } from "./cn";
import { field, item, surface } from "./surface";

export interface Option {
  value: string;
  label: string;
  /** A second, quieter word: a sample value. */
  hint?: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  label: string;
  className?: string;
  disabled?: boolean;
}

export function Select({ value, onChange, options, label, className, disabled }: Props) {
  return (
    <S.Root value={value} onValueChange={onChange} disabled={disabled}>
      <S.Trigger aria-label={label} className={cn(field, "inline-flex min-w-0 items-center justify-between gap-2 px-3 text-left data-[state=open]:border-ink/50", className)}>
        <span className="truncate">
          <S.Value />
        </span>
        <S.Icon className="text-quiet">
          <ChevronDown className="size-4" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={6} collisionPadding={12} className={cn(surface, "max-h-[min(360px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] max-w-[min(360px,calc(100vw-24px))] overflow-hidden")}>
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item key={o.value} value={o.value} className={cn(item, "pr-9")}>
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint && <span className="ml-auto max-w-40 truncate pl-4 text-xs text-quiet">{o.hint}</span>}
                <S.ItemIndicator className="absolute right-2.5">
                  <Check className="size-4" />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
