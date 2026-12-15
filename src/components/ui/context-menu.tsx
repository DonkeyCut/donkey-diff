import * as Menu from "@radix-ui/react-context-menu";
import { ChevronRight } from "lucide-react";
import { Fragment, type ReactNode } from "react";

export type ContextAction = {
  label: string;
  onSelect?: () => void;
  disabled?: boolean;
  separatorBefore?: boolean;
  /** Keyboard hint shown on the right, e.g. "⇧⌘D". */
  shortcut?: string;
  /** Opens a submenu instead of running an action. */
  items?: ContextAction[];
};
type Props = {
  children: ReactNode;
  items: ContextAction[];
  onOpen?: () => void;
};
const itemClass =
  "relative flex cursor-default items-center gap-6 rounded-sm px-2 py-1.5 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[disabled]:pointer-events-none data-[disabled]:opacity-50";
const contentClass =
  "z-50 min-w-48 max-h-(--radix-context-menu-content-available-height) overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md";
function Items({ items }: { items: ContextAction[] }) {
  return items.map((item, index) => (
    <Fragment key={item.label}>
      {item.separatorBefore && index > 0 && (
        <Menu.Separator className="-mx-1 my-1 h-px bg-border" />
      )}
      {item.items ? (
        <Menu.Sub>
          <Menu.SubTrigger
            disabled={item.disabled || !item.items.length}
            className={itemClass}
          >
            <span className="flex-1">{item.label}</span>
            <ChevronRight size={13} className="opacity-60" />
          </Menu.SubTrigger>
          <Menu.Portal>
            <Menu.SubContent
              className={contentClass}
              collisionPadding={8}
              sideOffset={2}
            >
              <Items items={item.items} />
            </Menu.SubContent>
          </Menu.Portal>
        </Menu.Sub>
      ) : (
        <Menu.Item
          disabled={item.disabled}
          onSelect={item.onSelect}
          className={itemClass}
        >
          <span className="flex-1">{item.label}</span>
          {item.shortcut && (
            <span
              aria-hidden="true"
              className="text-xs tracking-widest opacity-60"
            >
              {item.shortcut}
            </span>
          )}
        </Menu.Item>
      )}
    </Fragment>
  ));
}
export function ContextMenu({ children, items, onOpen }: Props) {
  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (open) onOpen?.();
      }}
    >
      <Menu.Trigger asChild>{children}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className={contentClass} collisionPadding={8}>
          <Items items={items} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
