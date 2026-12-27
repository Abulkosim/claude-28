import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "./cn";

export const button = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-medium transition-[background-color,color,opacity] duration-150 disabled:opacity-40 [&_svg]:size-[18px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** One per screen. */
        primary: "bg-ink text-floor hover:bg-ink/85 active:bg-ink/75",
        secondary: "bg-ink/8 text-ink hover:bg-ink/14 active:bg-ink/18",
        ghost: "text-ink hover:bg-ink/8 active:bg-ink/14 data-[state=open]:bg-ink/8",
        text: "editable text-ink",
      },
      size: {
        md: "h-10 px-4",
        lg: "h-12 px-5 text-base",
        icon: "size-10",
        inline: "h-auto rounded-none p-0 relative pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-2.5",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

type Props = ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, type = "button", ...props }: Props) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp type={asChild ? undefined : type} className={cn(button({ variant, size: size ?? (variant === "text" ? "inline" : "md") }), className)} {...props} />;
}
