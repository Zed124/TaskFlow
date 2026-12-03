import type { ReactNode } from "react";
import { useUiStore } from "@/app/ui-store";
import { useCloudSync } from "@/features/sync/use-cloud-sync";
import { useAccountState } from "./account-context";
import { AuthScreen } from "./auth-screen";

/**
 * Until this device is signed in or set up as a guest, shows the sign-in screen instead of the
 * app. Signed-in devices sync in the background.
 */
export function AccountGate({ children }: { children: ReactNode }) {
  const { mode } = useAccountState();
  const authOpen = useUiStore((s) => s.authOpen);
  useCloudSync(mode === "cloud");
  if (mode === "unset" || authOpen) return <AuthScreen />;
  return children;
}
