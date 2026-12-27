import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { useRef, type ReactNode } from "react";
import { Button } from "./button";
import { cn } from "./cn";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  closeLabel: string;
  children: ReactNode;
  className?: string;
}

export function Dialog({ open, onOpenChange, title, description, closeLabel, children, className }: Props) {
  // A dialog can be opened by a key, a menu or a button, so it remembers where the person was.
  const from = useRef<Element | null>(null);
  const was = useRef(false);
  if (open && !was.current) from.current = document.activeElement;
  was.current = open;
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-[rgb(20_23_26/0.42)] data-[state=open]:animate-appear night:bg-[rgb(0_0_0/0.6)]" />
        <D.Content
          onOpenAutoFocus={(e) => {
            // Start on the thing to do, not on the way out.
            e.preventDefault();
            const box = e.currentTarget as HTMLElement;
            (box.querySelector<HTMLElement>("[data-start]") ?? box).focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const back = from.current as HTMLElement | null;
            // When the dialog led to another screen, that screen has taken the focus.
            if (back?.isConnected && (document.activeElement === document.body || document.activeElement === null)) back.focus();
          }}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-24px)] w-[min(600px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-control bg-lift p-6 text-ink outline-none data-[state=open]:animate-appear sm:p-8",
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <D.Title className="condensed text-xl">{title}</D.Title>
            <D.Close asChild>
              <Button variant="ghost" size="icon" aria-label={closeLabel} className="-mr-3 -mt-1.5">
                <X />
              </Button>
            </D.Close>
          </div>
          {description && <D.Description className="mt-2 max-w-[52ch] text-base text-quiet">{description}</D.Description>}
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
