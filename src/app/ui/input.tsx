import type { ComponentProps } from "react";
import { cn } from "./cn";
import { field } from "./surface";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(field, "min-w-0 px-3 focus-visible:outline-offset-0", className)} {...props} />;
}
