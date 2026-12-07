import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ArchiveRestore, Check, Circle, PanelRight, Trash2 } from "lucide-react";
import type { TaskListItem } from "@/domain/task";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useTaskActions } from "../use-task-actions";
import { useTaskDrawer } from "../use-task-drawer";

type MenuTask = Pick<TaskListItem, "id" | "title" | "status" | "archivedAt">;

/**
 * Right-click menu for a task wherever it is shown (lists, board, calendar, timeline, dashboard).
 * `children` must be a single element that accepts props and a ref (it becomes the trigger).
 * Delete asks first, like the task panel's menu, and can be undone from the toast.
 * The hooks live in the menu's content, so long lists don't pay for them on every row.
 */
export function TaskContextMenu({ task, children }: { task: MenuTask; children: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent>
          <TaskMenuItems task={task} onDelete={() => setConfirming(true)} />
        </ContextMenuContent>
      </ContextMenu>
      {confirming && <ConfirmDelete task={task} onClose={() => setConfirming(false)} />}
    </>
  );
}

function TaskMenuItems({ task, onDelete }: { task: MenuTask; onDelete: () => void }) {
  const { t } = useTranslation();
  const { open } = useTaskDrawer();
  const { setStatus, archive, unarchive } = useTaskActions();
  const done = task.status === "completed";
  return (
    <>
      <ContextMenuItem icon={PanelRight} onSelect={() => open(task.id)}>
        {t("tasks.actions.open")}
      </ContextMenuItem>
      <ContextMenuItem
        icon={done ? Circle : Check}
        onSelect={() => setStatus.mutate({ id: task.id, status: done ? "todo" : "completed" })}
      >
        {t(done ? "status.markIncomplete" : "status.markComplete")}
      </ContextMenuItem>
      {task.archivedAt ? (
        <ContextMenuItem icon={ArchiveRestore} onSelect={() => unarchive.mutate(task.id)}>
          {t("common.unarchive")}
        </ContextMenuItem>
      ) : (
        <ContextMenuItem icon={Archive} onSelect={() => archive.mutate(task.id)}>
          {t("common.archive")}
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem icon={Trash2} destructive onSelect={onDelete}>
        {t("tasks.actions.delete")}
      </ContextMenuItem>
    </>
  );
}

function ConfirmDelete({ task, onClose }: { task: MenuTask; onClose: () => void }) {
  const { t } = useTranslation();
  const { remove } = useTaskActions();
  return (
    <ConfirmDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("tasks.actions.deleteConfirmTitle", { title: task.title })}
      description={t("tasks.actions.deleteConfirmBody")}
      confirmLabel={t("common.delete")}
      cancelLabel={t("common.cancel")}
      destructive
      onConfirm={() => remove.mutate(task.id)}
    />
  );
}
