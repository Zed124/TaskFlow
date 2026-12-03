import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CloudCheck, CloudOff, HardDrive, KeyRound, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { Tooltip } from "@/components/ui/tooltip";
import { useAccountState } from "@/features/account/account-context";
import { useSyncStatus } from "./sync-status";

/** Re-render every 30 s so "synced 2 minutes ago" stays true. */
function useMinuteTick(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
}

/** Small top-bar status: sync state when signed in, a guest reminder otherwise. Opens Settings. */
export function SyncIndicator() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const account = useAccountState();
  const { phase, lastSyncedAt, error } = useSyncStatus();
  useMinuteTick();

  let Icon = CloudCheck;
  let label: string;
  let tone = "text-fg-subtle";
  if (account.mode !== "cloud") {
    Icon = HardDrive;
    label = t("sync.guest");
  } else if (phase === "syncing") {
    Icon = RefreshCw;
    label = t("sync.syncing");
  } else if (phase === "offline") {
    Icon = CloudOff;
    label = t("sync.offline");
  } else if (phase === "reauth") {
    Icon = KeyRound;
    label = t("sync.reauth");
    tone = "text-warning";
  } else if (phase === "update_required") {
    Icon = AlertTriangle;
    label = t("sync.update_required");
    tone = "text-warning";
  } else if (phase === "error") {
    Icon = AlertTriangle;
    label = t("sync.error", { message: error ?? "" });
    tone = "text-danger";
  } else {
    const last = lastSyncedAt ? new Date(lastSyncedAt).toISOString() : account.lastSyncedAt;
    label = last ? t("sync.synced", { when: formatRelative(last) }) : t("sync.syncedNever");
  }

  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        onClick={() => void navigate("/settings")}
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors duration-100 hover:bg-hover hover:text-fg",
          tone,
        )}
      >
        <Icon
          className={cn(
            "size-4",
            phase === "syncing" && account.mode === "cloud" && "animate-spin",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
    </Tooltip>
  );
}
