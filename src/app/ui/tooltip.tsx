import { Tooltip as T } from "radix-ui";
import type { ReactNode } from "react";

export const TooltipProvider = ({ children }: { children: ReactNode }) => <T.Provider delayDuration={450}>{children}</T.Provider>;

export function Tooltip({ text, keys, children }: { text: string; keys?: string; children: ReactNode }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content sideOffset={6} collisionPadding={12} className="z-50 max-w-72 select-none rounded-inner bg-ink px-2.5 py-1.5 text-xs text-floor data-[state=delayed-open]:animate-appear">
          {text}
          {keys && <span className="ml-2 opacity-65">{keys}</span>}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
