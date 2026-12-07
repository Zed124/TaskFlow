import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Row, Section } from "@/features/settings/settings-rows";
import { useSetting } from "@/features/settings/use-settings";
import { formatRelative } from "@/lib/format";
import { appVersion, nativeUpdater } from "@/platform/updater";
import { useUpdateStatus } from "./update-runner";

/** Settings → Updates: version, the automatic switch, and a manual check. */
export function UpdateSettings() {
  const { t } = useTranslation();
  const [automatic, setAutomatic] = useSetting("updates.auto");
  const { phase, runner } = useUpdateStatus();
  const [version, setVersion] = useState(__APP_VERSION__);
  useEffect(() => {
    void appVersion().then(setVersion);
  }, []);

  let status: string;
  switch (phase.kind) {
    case "checking":
      status = t("updates.status.checking");
      break;
    case "upToDate":
      status = t("updates.status.upToDate", {
        when: formatRelative(new Date(phase.checkedAt).toISOString()),
      });
      break;
    case "available":
      status = t("updates.status.available", { version: phase.info.version });
      break;
    case "downloading":
      status = t("updates.status.downloading", { version: phase.info.version });
      break;
    case "ready":
      status = t("updates.status.ready", { version: phase.info.version });
      break;
    case "error":
      status = t("updates.status.error", { message: phase.message });
      break;
    default:
      status = nativeUpdater.enabled ? t("updates.status.idle") : t("updates.status.disabled");
  }

  const busy = phase.kind === "checking" || phase.kind === "downloading";
  const waiting = phase.kind === "ready" || phase.kind === "available";

  return (
    <Section title={t("updates.title")}>
      <Row label={t("updates.version", { version })} hint={status}>
        {waiting ? (
          <Button size="sm" variant="primary" onClick={() => void runner?.installNow()}>
            {t(phase.kind === "ready" ? "updates.restart" : "updates.install")}
          </Button>
        ) : (
          <Button
            size="sm"
            loading={busy}
            disabled={!nativeUpdater.enabled || busy || !runner}
            onClick={() => void runner?.check()}
          >
            {t("updates.check")}
          </Button>
        )}
      </Row>
      <Row label={t("updates.auto")} hint={t("updates.autoHint")} htmlFor="updates-auto">
        <Switch id="updates-auto" checked={automatic} onCheckedChange={setAutomatic} />
      </Row>
    </Section>
  );
}
