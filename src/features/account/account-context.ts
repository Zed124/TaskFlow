import { createContext, createElement, useContext, type ReactNode } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServices } from "@/app/use-services";
import type { AccountManager } from "./account-manager";
import type { AccountMode, AccountState } from "./account-state";

const AccountManagerContext = createContext<AccountManager | null>(null);

export function AccountManagerProvider({
  manager,
  children,
}: {
  manager: AccountManager;
  children: ReactNode;
}) {
  return createElement(AccountManagerContext.Provider, { value: manager }, children);
}

export function useAccountManager(): AccountManager {
  const manager = useContext(AccountManagerContext);
  if (!manager) throw new Error("useAccountManager outside AccountManagerProvider");
  return manager;
}

export const accountQueryKey = ["account"] as const;

/** This device's account mode and email (preloaded by the boot gate). */
export function useAccountState(): AccountState {
  const { account } = useServices();
  return useSuspenseQuery({ queryKey: accountQueryKey, queryFn: () => account.get() }).data;
}

export function useSetAccountMode() {
  const { account } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ mode, email }: { mode: AccountMode; email?: string | null }) =>
      account.set(mode, email ?? null),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountQueryKey }),
  }).mutateAsync;
}
