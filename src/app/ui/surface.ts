/** What floats above the floor: popovers, menus, selects. The one shadow on the page, there because it floats. */
export const surface =
  "z-50 rounded-control border border-rule bg-lift text-ink shadow-[0_8px_28px_rgb(0_0_0/0.16)] outline-none data-[state=open]:animate-settle";

export const item =
  "relative flex min-h-9 cursor-default select-none items-center gap-2 rounded-inner px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-ink/8 data-[disabled]:opacity-40 pointer-coarse:min-h-11";

export const field =
  "h-10 rounded-control border border-rule bg-lift text-sm text-ink transition-[border-color] duration-150 hover:border-ink/35 disabled:opacity-40";
