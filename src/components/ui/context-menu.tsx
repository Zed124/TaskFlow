import type { ComponentProps, ReactNode } from "react";
import { ContextMenu as M } from "radix-ui";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/** Right-click menu (also opened by the Menu key or Shift+F10). Styled like DropdownMenu. */
export const ContextMenu = M.Root;
export const ContextMenuTrigger = M.Trigger;

export function ContextMenuContent({ className, ...props }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        className={cn(
          "z-50 min-w-44 animate-pop-in rounded-md border border-line-strong bg-overlay p-1 shadow-popover",
          className,
        )}
        {...props}
      />
    </M.Portal>
  );
}

interface ItemProps extends ComponentProps<typeof M.Item> {
  icon?: LucideIcon;
  destructive?: boolean;
  children: ReactNode;
}

export function ContextMenuItem({
  icon: Icon,
  destructive,
  className,
  children,
  ...props
}: ItemProps) {
  return (
    <M.Item
      className={cn(
        "flex h-7 items-center gap-2 rounded-sm px-2 text-sm text-fg outline-none select-none",
        "data-[disabled]:opacity-45 data-[highlighted]:bg-hover",
        destructive && "text-danger",
        className,
      )}
      {...props}
    >
      {Icon && (
        <Icon
          className={cn("size-4", destructive ? "text-danger" : "text-fg-subtle")}
          strokeWidth={1.75}
          aria-hidden
        />
      )}
      <span className="flex-1">{children}</span>
    </M.Item>
  );
}

export function ContextMenuSeparator() {
  return <M.Separator className="-mx-1 my-1 h-px bg-line" />;
}
