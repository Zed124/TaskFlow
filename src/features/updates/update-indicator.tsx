import { useTranslation } from "react-i18next";
import { ArrowDownToLine, RotateCw } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { useUpdateStatus } from "./update-runner";

/** Top-bar button, shown only when an update is waiting. */
export function UpdateIndicator() {
  const { t } = useTranslation();
  const { phase, runner } = useUpdateStatus();
  if (!runner || (phase.kind !== "ready" && phase.kind !== "available")) return null;

  const ready = phase.kind === "ready";
  const Icon = ready ? RotateCw : ArrowDownToLine;
  return (
    <Tooltip
      content={t(ready ? "updates.readyHint" : "updates.availableHint", {
        version: phase.info.version,
      })}
    >
      <button
        type="button"
        onClick={() => void runner.installNow()}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-xs font-medium text-accent-text transition-colors hover:bg-accent/25"
      >
        <Icon className="size-3.5" strokeWidth={2} aria-hidden />
        {t(ready ? "updates.restart" : "updates.install")}
      </button>
    </Tooltip>
  );
}
