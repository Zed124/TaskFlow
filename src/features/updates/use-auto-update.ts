import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "@/app/toast-store";
import { useSetting } from "@/features/settings/use-settings";
import { flushEdits } from "@/features/system/flush";
import { nativeUpdater } from "@/platform/updater";
import { createUpdateRunner, useUpdateStatus } from "./update-runner";

/** First look shortly after start (not during it), then every few hours. */
const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Mounted once in the app shell: owns the update runner and its schedule. */
export function useAutoUpdate(): void {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [automatic] = useSetting("updates.auto");
  const latest = useRef({ automatic, t });
  useEffect(() => {
    latest.current = { automatic, t };
  });

  useEffect(() => {
    const runner = createUpdateRunner({
      updater: nativeUpdater,
      automatic: () => latest.current.automatic,
      flush: () => flushEdits(queryClient),
      onReady: (info) => {
        toast.info(latest.current.t("updates.readyToast", { version: info.version }));
      },
    });
    useUpdateStatus.setState({ runner });
    if (!nativeUpdater.enabled) return;
    const first = setTimeout(() => void runner.check(), FIRST_CHECK_MS);
    const every = setInterval(() => void runner.check(), CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      useUpdateStatus.setState({ runner: null });
    };
  }, [queryClient]);
}
