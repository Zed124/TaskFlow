import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/lib/errors";
import { formatRelative } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useUiStore } from "@/app/ui-store";
import { toast } from "@/app/toast-store";
import { Row, Section } from "@/features/settings/settings-rows";
import { useSyncStatus } from "@/features/sync/sync-status";
import { useAccountManager, useAccountState, useSetAccountMode } from "./account-context";

/** Settings → Account: who is signed in and sync state, or the guest warning. */
export function AccountSettings() {
  const { t } = useTranslation();
  const account = useAccountState();
  const manager = useAccountManager();
  const setMode = useSetAccountMode();
  const setAuthOpen = useUiStore((s) => s.setAuthOpen);
  const queryClient = useQueryClient();
  const { phase, lastSyncedAt, error, requestSync } = useSyncStatus();
  const [confirm, setConfirm] = useState<null | "signOut" | { unsynced: number }>(null);
  const [busy, setBusy] = useState(false);

  if (account.mode !== "cloud") {
    return (
      <Section title={t("settings.account.title")}>
        <div className="flex items-center justify-between gap-6 py-4">
          <div className="min-w-0">
            <p className="text-sm text-fg">{t("settings.account.guestTitle")}</p>
            <p className="mt-0.5 text-xs text-fg-subtle">{t("settings.account.guestBody")}</p>
          </div>
          <Button variant="primary" className="shrink-0" onClick={() => setAuthOpen(true)}>
            {t("settings.account.guestAction")}
          </Button>
        </div>
      </Section>
    );
  }

  const last = lastSyncedAt ? new Date(lastSyncedAt).toISOString() : account.lastSyncedAt;
  const statusText =
    phase === "syncing"
      ? t("sync.syncing")
      : phase === "offline"
        ? t("sync.offline")
        : phase === "reauth"
          ? t("sync.reauth")
          : phase === "update_required"
            ? t("sync.update_required")
            : phase === "error"
              ? t("sync.error", { message: error ?? "" })
              : last
                ? t("sync.synced", { when: formatRelative(last) })
                : t("sync.syncedNever");

  const signOut = async (discardUnsynced: boolean) => {
    setBusy(true);
    try {
      const result = await manager.signOut({ discardUnsynced });
      if (result.status === "unsynced") {
        setConfirm({ unsynced: result.pending });
        return;
      }
      await setMode({ mode: "unset" });
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "settings" });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={t("settings.account.title")}>
      <Row label={t("settings.account.signedInAs")}>
        <span className="selectable truncate text-sm text-fg-muted">{account.email}</span>
      </Row>
      <Row label={t("settings.account.status")} hint={statusText}>
        {phase === "reauth" ? (
          <Button variant="primary" onClick={() => setAuthOpen(true)}>
            {t("settings.account.reauthAction")}
          </Button>
        ) : (
          <Button loading={phase === "syncing"} onClick={requestSync}>
            {t("settings.account.syncNow")}
          </Button>
        )}
      </Row>
      <Row label={t("settings.account.signOut")}>
        <Button variant="danger" loading={busy} onClick={() => setConfirm("signOut")}>
          {t("settings.account.signOut")}
        </Button>
      </Row>
      <ConfirmDialog
        open={confirm === "signOut"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("settings.account.signOutTitle", { email: account.email ?? "" })}
        description={t("settings.account.signOutBody")}
        confirmLabel={t("settings.account.signOut")}
        cancelLabel={t("settings.account.cancel")}
        destructive
        onConfirm={() => void signOut(false)}
      />
      <ConfirmDialog
        open={typeof confirm === "object" && confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("settings.account.signOutUnsyncedTitle")}
        description={t("settings.account.signOutUnsyncedBody", {
          count: typeof confirm === "object" && confirm ? confirm.unsynced : 0,
        })}
        confirmLabel={t("settings.account.signOutAnyway")}
        cancelLabel={t("settings.account.cancel")}
        destructive
        onConfirm={() => void signOut(true)}
      />
    </Section>
  );
}
