import { ChevronDown, ChevronUp } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "./cn";

export const Table = ({ className, ...p }: ComponentProps<"table">) => <table className={cn("w-full border-collapse text-sm", className)} {...p} />;

export const Tr = ({ className, ...p }: ComponentProps<"tr">) => <tr className={cn("border-b border-rule", className)} {...p} />;

type Cell = { num?: boolean };

export const Td = ({ className, num, ...p }: ComponentProps<"td"> & Cell) => (
  <td className={cn("h-11 px-3 align-middle first:pl-0 last:pr-0", num && "whitespace-nowrap text-right", className)} {...p} />
);

interface ThProps extends ComponentProps<"th">, Cell {
  /** Present when the column can be sorted. */
  sort?: "ascending" | "descending" | "none";
  onSort?: () => void;
}

export function Th({ className, num, sort, onSort, children, ...p }: ThProps) {
  const arrow = sort === "ascending" ? <ChevronUp /> : <ChevronDown />;
  return (
    <th scope="col" aria-sort={sort} className={cn("h-10 px-3 text-left align-middle text-xs font-normal text-quiet first:pl-0 last:pr-0", num && "text-right", className)} {...p}>
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className={cn("group/th relative inline-flex min-h-8 items-center gap-0.5 whitespace-nowrap transition-colors duration-150 hover:text-ink pointer-coarse:min-h-10 [&_svg]:size-3.5", num && "flex-row-reverse", sort !== "none" && "font-medium text-ink")}
        >
          {children}
          <span className={cn("transition-opacity duration-150", num && "absolute -left-4", sort === "none" && "opacity-0 group-hover/th:opacity-60")}>{arrow}</span>
        </button>
      ) : (
        children
      )}
    </th>
  );
}
