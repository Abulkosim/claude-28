import { Check } from "lucide-react";
import { DropdownMenu as M } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";
import { item, surface } from "./surface";

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ className, ...props }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content sideOffset={6} align="end" collisionPadding={12} className={cn(surface, "min-w-44 p-1", className)} {...props} />
    </M.Portal>
  );
}

export function MenuRadio<V extends string>({ value, onChange, options }: { value: V; onChange: (v: V) => void; options: { value: V; label: ReactNode; lang?: string }[] }) {
  return (
    <M.RadioGroup value={value} onValueChange={(v) => onChange(v as V)}>
      {options.map((o) => (
        <M.RadioItem key={o.value} value={o.value} lang={o.lang} className={cn(item, "pr-9")}>
          {o.label}
          <M.ItemIndicator className="absolute right-2.5">
            <Check className="size-4" />
          </M.ItemIndicator>
        </M.RadioItem>
      ))}
    </M.RadioGroup>
  );
}

export const MenuItem = ({ className, ...props }: ComponentProps<typeof M.Item>) => <M.Item className={cn(item, className)} {...props} />;
export const MenuLabel = ({ className, ...props }: ComponentProps<typeof M.Label>) => <M.Label className={cn("px-2.5 pb-1 pt-2 text-xs text-quiet", className)} {...props} />;
export const MenuSeparator = () => <M.Separator className="mx-2.5 my-1 h-px bg-rule" />;
