import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { addDays, addWeeks, startOfWeek } from "date-fns";
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  Check,
  Circle,
  CircleDot,
  ClipboardCopy,
  Copy,
  Flag,
  FolderKanban,
  Pencil,
  Play,
  Square,
  Tags,
  Trash2,
} from "lucide-react";
import { TASK_PRIORITIES, TASK_STATUSES, type TaskListItem } from "@/domain/task";
import { toast } from "@/app/toast-store";
import { ColorDot } from "@/components/ui/color-dot";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useCategories } from "@/features/categories/use-categories";
import { useProjects } from "@/features/projects/use-projects";
import { useSetting } from "@/features/settings/use-settings";
import { useActiveTimer, useTimerActions } from "@/features/time-tracking/use-timer";
import { toLocalDate, todayLocal } from "@/lib/time";
import { useTaskActions } from "../use-task-actions";
import { useTaskDrawer } from "../use-task-drawer";
import { PriorityIcon } from "./priority-icon";
import { StatusIcon } from "./status-icon";

const NONE = "none";

/**
 * Right-click menu for a task wherever it is shown (lists, board, calendar, timeline, dashboard).
 * `children` must be a single element that accepts props and a ref (it becomes the trigger).
 * Delete asks first, like the task panel's menu, and can be undone from the toast.
 * The hooks live in the menu's content, so long lists don't pay for them on every row.
 */
export function TaskContextMenu({ task, children }: { task: TaskListItem; children: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent className="w-56">
          <TaskMenuItems task={task} onDelete={() => setConfirming(true)} />
        </ContextMenuContent>
      </ContextMenu>
      {confirming && <ConfirmDelete task={task} onClose={() => setConfirming(false)} />}
    </>
  );
}

function TaskMenuItems({ task, onDelete }: { task: TaskListItem; onDelete: () => void }) {
  const { t } = useTranslation();
  const { open } = useTaskDrawer();
  const { setStatus, update, duplicate, archive, unarchive } = useTaskActions();
  const done = task.status === "completed";

  const copyTitle = () => {
    navigator.clipboard.writeText(task.title).then(
      () => toast.info(t("tasks.menu.titleCopied")),
      () => toast.error(t("tasks.menu.copyFailed")),
    );
  };

  return (
    <>
      <ContextMenuItem icon={Pencil} onSelect={() => open(task.id)}>
        {t("tasks.menu.edit")}
      </ContextMenuItem>
      <ContextMenuItem
        icon={done ? Circle : Check}
        onSelect={() => setStatus.mutate({ id: task.id, status: done ? "todo" : "completed" })}
      >
        {t(done ? "status.markIncomplete" : "status.markComplete")}
      </ContextMenuItem>
      <TimerItem task={task} />

      <ContextMenuSeparator />

      <ContextMenuSub>
        <ContextMenuSubTrigger icon={CircleDot}>{t("status.label")}</ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={task.status}
            onValueChange={(value) => {
              const status = TASK_STATUSES.find((s) => s === value);
              if (status) setStatus.mutate({ id: task.id, status });
            }}
          >
            {TASK_STATUSES.map((s) => (
              <ContextMenuRadioItem key={s} value={s} icon={<StatusIcon status={s} />}>
                {t(`status.${s}`)}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <ContextMenuSub>
        <ContextMenuSubTrigger icon={Flag}>{t("priority.label")}</ContextMenuSubTrigger>
        <ContextMenuSubContent>
          <ContextMenuRadioGroup
            value={task.priority}
            onValueChange={(value) => {
              const priority = TASK_PRIORITIES.find((p) => p === value);
              if (priority) update.mutate({ id: task.id, patch: { priority } });
            }}
          >
            {[...TASK_PRIORITIES].reverse().map((p) => (
              <ContextMenuRadioItem key={p} value={p} icon={<PriorityIcon priority={p} />}>
                {t(`priority.${p}`)}
              </ContextMenuRadioItem>
            ))}
          </ContextMenuRadioGroup>
        </ContextMenuSubContent>
      </ContextMenuSub>

      <DueMenu task={task} />
      {/* Subtasks always live in their parent's project. */}
      {!task.parentId && <ProjectMenu task={task} />}
      <CategoryMenu task={task} />

      <ContextMenuSeparator />

      <ContextMenuItem
        icon={Copy}
        onSelect={() =>
          duplicate.mutate({ id: task.id, title: t("tasks.menu.copyTitle", { title: task.title }) })
        }
      >
        {t("tasks.menu.duplicate")}
      </ContextMenuItem>
      <ContextMenuItem icon={ClipboardCopy} onSelect={copyTitle}>
        {t("tasks.menu.copyText")}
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

/** Start the timer on this task, or stop it when it is already running here. */
function TimerItem({ task }: { task: TaskListItem }) {
  const { t } = useTranslation();
  const { data: active } = useActiveTimer();
  const { start, stop } = useTimerActions();
  if (active?.session.taskId === task.id && active.session.state === "running") {
    return (
      <ContextMenuItem icon={Square} onSelect={() => stop.mutate(task.title)}>
        {t("tasks.menu.stopTimer")}
      </ContextMenuItem>
    );
  }
  if (task.status === "completed" || task.status === "cancelled") return null;
  return (
    <ContextMenuItem icon={Play} onSelect={() => start.mutate(task.id)}>
      {t("tasks.time.start")}
    </ContextMenuItem>
  );
}

function DueMenu({ task }: { task: TaskListItem }) {
  const { t } = useTranslation();
  const { update } = useTaskActions();
  const [weekStartsOn] = useSetting("ui.weekStartsOn");
  const today = todayLocal();
  const now = new Date();
  const choices = {
    today,
    tomorrow: toLocalDate(addDays(now, 1)),
    nextWeek: toLocalDate(startOfWeek(addWeeks(now, 1), { weekStartsOn })),
  };
  const current =
    task.dueDate === null
      ? NONE
      : (Object.entries(choices).find(([, date]) => date === task.dueDate)?.[0] ?? "");

  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger icon={CalendarDays}>{t("tasks.menu.due")}</ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuRadioGroup
          value={current}
          onValueChange={(value) => {
            if (value === NONE) {
              update.mutate({ id: task.id, patch: { dueDate: null, dueTime: null } });
            } else if (value === "today" || value === "tomorrow" || value === "nextWeek") {
              update.mutate({ id: task.id, patch: { dueDate: choices[value] } });
            }
          }}
        >
          <ContextMenuRadioItem value="today">{t("tasks.menu.dueToday")}</ContextMenuRadioItem>
          <ContextMenuRadioItem value="tomorrow">
            {t("tasks.menu.dueTomorrow")}
          </ContextMenuRadioItem>
          <ContextMenuRadioItem value="nextWeek">
            {t("tasks.menu.dueNextWeek")}
          </ContextMenuRadioItem>
          <ContextMenuSeparator />
          <ContextMenuRadioItem value={NONE}>{t("tasks.menu.dueNone")}</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function ProjectMenu({ task }: { task: TaskListItem }) {
  const { t } = useTranslation();
  const { update } = useTaskActions();
  const { data: projects = [] } = useProjects(true);
  const shown = projects.filter((p) => !p.archivedAt || p.id === task.projectId);
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger icon={FolderKanban}>{t("tasks.menu.project")}</ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuRadioGroup
          value={task.projectId ?? NONE}
          onValueChange={(value) =>
            update.mutate({ id: task.id, patch: { projectId: value === NONE ? null : value } })
          }
        >
          <ContextMenuRadioItem value={NONE}>{t("tasks.noProject")}</ContextMenuRadioItem>
          {shown.length > 0 && <ContextMenuSeparator />}
          {shown.map((p) => (
            <ContextMenuRadioItem key={p.id} value={p.id} icon={<ColorDot color={p.color} />}>
              {p.name}
            </ContextMenuRadioItem>
          ))}
        </ContextMenuRadioGroup>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function CategoryMenu({ task }: { task: TaskListItem }) {
  const { t } = useTranslation();
  const { update } = useTaskActions();
  const { data: categories = [] } = useCategories();
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger icon={Tags}>{t("tasks.menu.category")}</ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuRadioGroup
          value={task.categoryId ?? NONE}
          onValueChange={(value) =>
            update.mutate({ id: task.id, patch: { categoryId: value === NONE ? null : value } })
          }
        >
          <ContextMenuRadioItem value={NONE}>{t("tasks.noCategory")}</ContextMenuRadioItem>
          {categories.length > 0 && <ContextMenuSeparator />}
          {categories.map((c) => (
            <ContextMenuRadioItem key={c.id} value={c.id} icon={<ColorDot color={c.color} />}>
              {c.name}
            </ContextMenuRadioItem>
          ))}
        </ContextMenuRadioGroup>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function ConfirmDelete({ task, onClose }: { task: TaskListItem; onClose: () => void }) {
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
