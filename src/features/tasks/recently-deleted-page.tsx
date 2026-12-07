import { useState } from "react";
import { useTranslation } from "react-i18next";
import { parseISO } from "date-fns";
import { RotateCcw, ListTree, Trash2 } from "lucide-react";
import { useServiceQuery } from "@/app/data";
import type { DeletedTaskItem } from "@/domain/task";
import { Button } from "@/components/ui/button";
import { ColorDot } from "@/components/ui/color-dot";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { formatDayHeading, formatInstant, formatStamp } from "@/lib/format";
import { groupBy } from "@/lib/group-by";
import { toLocalDate } from "@/lib/time";
import { PriorityIcon } from "./components/priority-icon";
import { StatusIcon } from "./components/status-icon";
import { useTaskActions } from "./use-task-actions";

/**
 * Recently deleted: tasks the person deleted, grouped by the day they were deleted. Restore
 * brings a task back with its subtasks; Delete forever is the app's explicit purge.
 */
export function RecentlyDeletedPage() {
  const { t } = useTranslation();
  const { data, isPending } = useServiceQuery(["tasks", "deleted"], (s) => s.tasks.listDeleted());
  const { purgeAll } = useTaskActions();
  const [confirmAll, setConfirmAll] = useState(false);
  const [purging, setPurging] = useState<DeletedTaskItem | null>(null);
  const items = data ?? [];
  const groups = groupBy(items, (item) => toLocalDate(parseISO(item.deletedAt)));

  return (
    <div className="flex min-h-full flex-col">
      {items.length > 0 && (
        <div className="flex items-center gap-4 px-(--tf-page-x) pt-3 pb-2">
          <p className="min-w-0 flex-1 text-xs text-fg-subtle">{t("deleted.intro")}</p>
          <Button size="sm" variant="danger" onClick={() => setConfirmAll(true)}>
            <Trash2 className="size-3.5" aria-hidden />
            {t("deleted.purgeAllButton")}
          </Button>
        </div>
      )}

      {isPending ? (
        <div className="flex flex-col gap-2 px-(--tf-page-x) py-4" aria-busy>
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-5" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Trash2}
          title={t("deleted.emptyTitle")}
          description={t("deleted.emptyBody")}
        />
      ) : (
        groups.map(([day, dayItems]) => {
          const heading = formatDayHeading(dayItems[0]?.deletedAt ?? day);
          return (
            <section key={day} className="mb-2">
              <h2 className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-canvas px-(--tf-page-x) py-2 text-xs font-semibold text-fg-muted">
                {heading}
                <span className="font-normal text-fg-subtle tabular-nums">{dayItems.length}</span>
              </h2>
              <ul aria-label={`${t("deleted.listLabel")}: ${heading}`}>
                {dayItems.map((item) => (
                  <DeletedRow key={item.id} item={item} onPurge={() => setPurging(item)} />
                ))}
              </ul>
            </section>
          );
        })
      )}

      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title={t("deleted.purgeAllTitle", { count: items.length })}
        description={t("deleted.purgeAllBody")}
        confirmLabel={t("deleted.purgeAllButton")}
        cancelLabel={t("common.cancel")}
        destructive
        onConfirm={() => purgeAll.mutate(undefined)}
      />
      {purging && <ConfirmPurge item={purging} onClose={() => setPurging(null)} />}
    </div>
  );
}

function DeletedRow({ item, onPurge }: { item: DeletedTaskItem; onPurge: () => void }) {
  const { t } = useTranslation();
  const { restore } = useTaskActions();
  const blocked = item.parentDeleted && item.parentTitle !== null;

  return (
    <li className="group flex h-row items-center gap-2 border-b border-line/60 px-(--tf-page-x) text-sm hover:bg-hover">
      <span title={t(`priority.${item.priority}`)} className="inline-flex">
        <PriorityIcon priority={item.priority} />
      </span>
      <span title={t(`status.${item.status}`)} className="inline-flex">
        <StatusIcon status={item.status} />
      </span>
      <span className="min-w-0 truncate text-fg-muted">{item.title}</span>

      {item.deletedSubtaskCount > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-fg-subtle tabular-nums">
          <ListTree className="size-3.5" strokeWidth={1.75} aria-hidden />
          {t("deleted.withSubtasks", { count: item.deletedSubtaskCount })}
        </span>
      )}
      {item.parentTitle && (
        <span className="hidden max-w-48 shrink-0 truncate text-xs text-fg-subtle md:inline">
          {t("deleted.subtaskOf", { title: item.parentTitle })}
        </span>
      )}

      <span className="flex-1" />

      {item.categoryName && (
        <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs text-fg-muted md:inline-flex">
          <ColorDot color={item.categoryColor} />
          {item.categoryName}
        </span>
      )}
      {item.projectName && (
        <span className="hidden max-w-40 shrink-0 truncate text-xs text-fg-subtle lg:inline">
          {item.projectName}
        </span>
      )}
      <span
        title={t("deleted.deletedAtFull", { date: formatInstant(item.deletedAt) })}
        className="hidden w-28 shrink-0 truncate text-end text-xs text-fg-subtle tabular-nums sm:inline"
      >
        {t("deleted.deletedAt", { date: formatStamp(item.deletedAt) })}
      </span>

      <div className="flex shrink-0 items-center gap-1">
        {blocked ? (
          <Tooltip content={t("deleted.restoreParentFirst", { title: item.parentTitle })}>
            {/* A disabled button gets no hover events: the span carries the tooltip. */}
            <span tabIndex={0} className="rounded-sm">
              <Button size="sm" variant="ghost" disabled className="pointer-events-none">
                <RotateCcw className="size-3.5" aria-hidden />
                {t("deleted.restore")}
              </Button>
            </span>
          </Tooltip>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            loading={restore.isPending && restore.variables === item.id}
            onClick={() => restore.mutate(item.id)}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            {t("deleted.restore")}
          </Button>
        )}
        <IconButton
          icon={Trash2}
          label={t("deleted.purge")}
          onClick={onPurge}
          className="hover:bg-danger/15 hover:text-danger"
        />
      </div>
    </li>
  );
}

function ConfirmPurge({ item, onClose }: { item: DeletedTaskItem; onClose: () => void }) {
  const { t } = useTranslation();
  const { purge } = useTaskActions();
  return (
    <ConfirmDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("deleted.purgeTitle", { title: item.title })}
      description={t("deleted.purgeBody")}
      confirmLabel={t("deleted.purge")}
      cancelLabel={t("common.cancel")}
      destructive
      onConfirm={() => purge.mutate(item.id)}
    />
  );
}
