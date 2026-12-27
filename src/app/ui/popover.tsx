import { Popover as P } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "./cn";
import { surface } from "./surface";

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;

export function PopoverContent({ className, ...props }: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content sideOffset={8} align="start" collisionPadding={12} className={cn(surface, "w-[min(320px,calc(100vw-24px))] p-4 text-sm", className)} {...props} />
    </P.Portal>
  );
}
