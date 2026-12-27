import { Switch as S } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "./cn";

export function Switch({ className, ...props }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        "relative inline-flex h-6 w-10 shrink-0 items-center rounded-control bg-ink/22 transition-colors duration-150 data-[state=checked]:bg-ink disabled:opacity-40 pointer-coarse:before:absolute pointer-coarse:before:-inset-2.5",
        className,
      )}
      {...props}
    >
      <S.Thumb className="block size-[18px] translate-x-[3px] rounded-inner bg-lift transition-transform duration-150 data-[state=checked]:translate-x-[19px] data-[state=checked]:bg-floor" />
    </S.Root>
  );
}
