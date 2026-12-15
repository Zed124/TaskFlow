import type { ComponentProps, ReactNode } from "react";
import { ContextMenu as M } from "radix-ui";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { Kbd } from "./kbd";

/** Right-click menu (also opened by the Menu key or Shift+F10). Styled like DropdownMenu. */
export const ContextMenu = M.Root;
export const ContextMenuTrigger = M.Trigger;
export const ContextMenuSub = M.Sub;
export const ContextMenuRadioGroup = M.RadioGroup;

const panel =
  "z-50 min-w-44 animate-pop-in rounded-md border border-line-strong bg-overlay p-1 shadow-popover";
const row =
  "flex h-7 items-center gap-2 rounded-sm px-2 text-sm text-fg outline-none select-none data-[disabled]:opacity-45 data-[highlighted]:bg-hover";

export function ContextMenuContent({ className, ...props }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content className={cn(panel, className)} {...props} />
    </M.Portal>
  );
}

function ItemIcon({ icon: Icon, destructive }: { icon?: LucideIcon; destructive?: boolean }) {
  if (!Icon) return null;
  return (
    <Icon
      className={cn("size-4 shrink-0", destructive ? "text-danger" : "text-fg-subtle")}
      strokeWidth={1.75}
      aria-hidden
    />
  );
}

interface ItemProps extends ComponentProps<typeof M.Item> {
  icon?: LucideIcon;
  shortcut?: string[];
  destructive?: boolean;
  children: ReactNode;
}

export function ContextMenuItem({
  icon,
  shortcut,
  destructive,
  className,
  children,
  ...props
}: ItemProps) {
  return (
    <M.Item className={cn(row, destructive && "text-danger", className)} {...props}>
      <ItemIcon icon={icon} destructive={destructive} />
      <span className="flex-1 truncate">{children}</span>
      {shortcut && <Kbd keys={shortcut} />}
    </M.Item>
  );
}

/** An item that opens a submenu (hover, or the right arrow key). */
export function ContextMenuSubTrigger({
  icon,
  className,
  children,
  ...props
}: ComponentProps<typeof M.SubTrigger> & { icon?: LucideIcon; children: ReactNode }) {
  return (
    <M.SubTrigger className={cn(row, "data-[state=open]:bg-hover", className)} {...props}>
      <ItemIcon icon={icon} />
      <span className="flex-1 truncate">{children}</span>
      <ChevronRight className="size-3.5 text-fg-subtle rtl:rotate-180" aria-hidden />
    </M.SubTrigger>
  );
}

export function ContextMenuSubContent({
  className,
  ...props
}: ComponentProps<typeof M.SubContent>) {
  return (
    <M.Portal>
      <M.SubContent
        sideOffset={2}
        className={cn(panel, "max-h-80 overflow-y-auto", className)}
        {...props}
      />
    </M.Portal>
  );
}

/** One choice of a radio group; the current one shows a check. `icon` is any small element. */
export function ContextMenuRadioItem({
  icon,
  className,
  children,
  ...props
}: ComponentProps<typeof M.RadioItem> & { icon?: ReactNode }) {
  return (
    <M.RadioItem className={cn(row, "relative ps-7", className)} {...props}>
      <M.ItemIndicator className="absolute start-2 inline-flex">
        <Check className="size-3.5 text-accent-text" aria-hidden />
      </M.ItemIndicator>
      {icon}
      <span className="flex-1 truncate">{children}</span>
    </M.RadioItem>
  );
}

export function ContextMenuLabel({ children }: { children: ReactNode }) {
  return (
    <M.Label className="px-2 pt-1.5 pb-1 text-2xs font-medium text-fg-subtle">{children}</M.Label>
  );
}

export function ContextMenuSeparator() {
  return <M.Separator className="-mx-1 my-1 h-px bg-line" />;
}
