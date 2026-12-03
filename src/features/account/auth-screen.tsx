import { useEffect, useState, type SyntheticEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Eye, EyeOff, HardDrive, Laptop, MailCheck, Merge, Cloud } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AppMark } from "@/app/layout/sidebar";
import { useUiStore } from "@/app/ui-store";
import { useSetting } from "@/features/settings/use-settings";
import { useSyncStatus } from "@/features/sync/sync-status";
import { lifecycle } from "@/platform/desktop";
import { useAccountManager, useAccountState, useSetAccountMode } from "./account-context";
import type { ConnectResult, FirstSyncChoice } from "./account-manager";
import { AuthError } from "./firebase-auth";
import { BrokerError } from "./broker";

type Step =
  | { kind: "form" }
  | { kind: "reset"; sent: boolean }
  | { kind: "verify"; email: string; note: string | null }
  | { kind: "choose"; email: string; local: number; cloud: number };

const MIN_PASSWORD = 8;

/**
 * Full-window sign-in. Shown on first launch (until the person signs in or chooses to stay a
 * guest), from Settings for guests, and when a saved sign-in stops working.
 */
export function AuthScreen() {
  const { t } = useTranslation();
  const manager = useAccountManager();
  const account = useAccountState();
  const setMode = useSetAccountMode();
  const setAuthOpen = useUiStore((s) => s.setAuthOpen);
  const [, setOnboarded] = useSetting("onboarding.completed");
  const queryClient = useQueryClient();

  const relock = account.mode === "cloud"; // signed in before; the saved sign-in stopped working
  const canGoBack = account.mode !== "unset";
  const [tab, setTab] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState(account.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState<Step>({ kind: "form" });
  const [choice, setChoice] = useState<FirstSyncChoice>("merge");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guestOpen, setGuestOpen] = useState(false);

  // The app shell (which normally handles Quit from the tray) isn't mounted here.
  useEffect(() => {
    const subscription = lifecycle.onQuitRequested(() => void lifecycle.exit());
    return () => void subscription.then((unlisten) => unlisten());
  }, []);

  const describe = (e: unknown): string => {
    if (e instanceof AuthError) {
      return e.code === "unknown"
        ? t("account.errors.unknown", { message: e.message })
        : t(`account.errors.${e.code}`);
    }
    if (e instanceof BrokerError) {
      if (e.code === "offline") return t("account.errors.offline");
      if (e.code === "database_unavailable") return t("account.errors.database_unavailable");
    }
    return t("account.errors.unknown", { message: errorMessage(e) });
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };

  const finish = async (signedInEmail: string, existingAccount: boolean) => {
    await setMode({ mode: "cloud", email: signedInEmail });
    if (existingAccount) setOnboarded(true); // they know TaskFlow; skip the first-run tour
    await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "settings" });
    setAuthOpen(false);
    const status = useSyncStatus.getState();
    status.set({ phase: "idle", error: null });
    status.requestSync(); // no-op until the sync loop starts; it syncs on start anyway
  };

  const handle = async (result: ConnectResult, existingAccount: boolean) => {
    switch (result.status) {
      case "ready":
        await finish(result.email, existingAccount);
        return;
      case "verify_email":
        setStep({ kind: "verify", email: result.email, note: null });
        return;
      case "choose":
        setStep({
          kind: "choose",
          email: result.email,
          local: result.localTasks,
          cloud: result.cloudTasks,
        });
        return;
      case "not_allowed":
        await manager.forget();
        setError(t("account.notAllowed", { email: result.email }));
        return;
    }
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (tab === "signUp" && password.length < MIN_PASSWORD) {
      setError(t("account.errors.weak_password"));
      return;
    }
    void run(async () => {
      if (tab === "signIn") await handle(await manager.signIn(email, password), true);
      else await handle(await manager.signUp(email, password), false);
      setPassword("");
    });
  };

  const continueAsGuest = () =>
    void run(async () => {
      await setMode({ mode: "guest" });
      setAuthOpen(false);
    });

  let body: ReactNode;
  if (step.kind === "verify") {
    body = (
      <Panel icon={MailCheck} title={t("account.verifyTitle")}>
        <p className="text-sm text-fg-muted">{t("account.verifyBody", { email: step.email })}</p>
        {step.note && <p className="mt-3 text-sm text-fg">{step.note}</p>}
        <div className="mt-5 flex flex-col gap-2">
          <Button
            variant="primary"
            loading={busy}
            onClick={() =>
              void run(async () => {
                const result = await manager.connect();
                if (result.status === "verify_email") {
                  setStep({ ...step, note: t("account.verifyStill") });
                } else {
                  await handle(result, false);
                }
              })
            }
          >
            {t("account.verifyDone")}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await manager.resendVerification();
                setStep({ ...step, note: t("account.verifyResent") });
              })
            }
          >
            {t("account.verifyResend")}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await manager.forget();
                setStep({ kind: "form" });
              })
            }
          >
            {t("account.useOther")}
          </Button>
        </div>
      </Panel>
    );
  } else if (step.kind === "choose") {
    body = (
      <Panel icon={Laptop} title={t("account.chooseTitle")}>
        <p className="text-sm text-fg-muted">{t("account.chooseBody")}</p>
        <p className="mt-2 text-xs text-fg-subtle">
          {t("account.chooseCounts", { local: step.local, cloud: step.cloud })}
        </p>
        <div role="radiogroup" aria-label={t("account.chooseTitle")} className="mt-4 grid gap-2">
          <ChoiceCard
            selected={choice === "merge"}
            onSelect={() => setChoice("merge")}
            icon={Merge}
            title={t("account.chooseMerge")}
            hint={t("account.chooseMergeHint")}
          />
          <ChoiceCard
            selected={choice === "replace"}
            onSelect={() => setChoice("replace")}
            icon={Cloud}
            title={t("account.chooseReplace")}
            hint={t("account.chooseReplaceHint")}
          />
        </div>
        <Button
          variant="primary"
          className="mt-5 w-full"
          loading={busy}
          onClick={() =>
            void run(async () => {
              await manager.resolveFirstSync(choice);
              await finish(step.email, true);
            })
          }
        >
          {t("account.chooseContinue")}
        </Button>
      </Panel>
    );
  } else if (step.kind === "reset") {
    body = (
      <Panel title={t("account.resetTitle")}>
        {step.sent ? (
          <p className="text-sm text-fg-muted">{t("account.resetSent", { email })}</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await manager.sendPasswordReset(email);
                setStep({ kind: "reset", sent: true });
              });
            }}
          >
            <p className="text-sm text-fg-muted">{t("account.resetBody")}</p>
            <Field label={t("account.email")} htmlFor="auth-reset-email">
              <Input
                id="auth-reset-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" className="mt-5 w-full" loading={busy}>
              {t("account.resetSend")}
            </Button>
          </form>
        )}
        <Button
          variant="ghost"
          className="mt-2 w-full"
          onClick={() => {
            setError(null);
            setStep({ kind: "form" });
          }}
        >
          {t("account.back")}
        </Button>
      </Panel>
    );
  } else {
    body = (
      <div className="w-full">
        <div className="mb-6 flex justify-center">
          <AppMark />
        </div>
        <h1 className="text-center font-display text-xl font-semibold tracking-[-0.01em] text-fg">
          {relock ? t("account.relockTitle") : t("account.welcomeTitle")}
        </h1>
        <p className="mt-1.5 text-center text-sm text-fg-muted">
          {relock ? t("account.relockBody") : t("account.welcomeBody")}
        </p>

        <div className="mt-6 rounded-lg border border-line bg-surface p-5 shadow-popover">
          {!relock && (
            <div className="mb-4 flex justify-center">
              <SegmentedControl
                aria-label={t("account.welcomeTitle")}
                value={tab}
                onValueChange={(next) => {
                  setTab(next);
                  setError(null);
                }}
                options={[
                  { value: "signIn", label: t("account.signInTab") },
                  { value: "signUp", label: t("account.signUpTab") },
                ]}
              />
            </div>
          )}
          <form onSubmit={submit} noValidate>
            <Field label={t("account.email")} htmlFor="auth-email">
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                autoFocus={!relock}
                readOnly={relock}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field
              label={t("account.password")}
              htmlFor="auth-password"
              hint={tab === "signUp" ? t("account.passwordHint") : undefined}
            >
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={tab === "signUp" ? "new-password" : "current-password"}
                  autoFocus={relock}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pe-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t("account.hidePassword") : t("account.showPassword")}
                  className="absolute inset-y-0 end-0 flex w-8 items-center justify-center text-fg-subtle hover:text-fg"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" aria-hidden />
                  ) : (
                    <Eye className="size-4" aria-hidden />
                  )}
                </button>
              </div>
            </Field>
            <Button
              type="submit"
              variant="primary"
              className="mt-5 w-full"
              loading={busy}
              disabled={!email.trim() || !password}
            >
              {tab === "signIn" ? t("account.signIn") : t("account.signUp")}
            </Button>
          </form>
          {tab === "signIn" && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep({ kind: "reset", sent: false });
              }}
              className="mx-auto mt-3 block text-xs text-fg-muted underline-offset-2 hover:text-fg hover:underline"
            >
              {t("account.forgot")}
            </button>
          )}
        </div>

        {!canGoBack && (
          <div className="mt-6">
            <div className="flex items-center gap-3 text-2xs text-fg-subtle" aria-hidden>
              <span className="h-px flex-1 bg-line" />
              {t("account.or")}
              <span className="h-px flex-1 bg-line" />
            </div>
            <Button
              variant="ghost"
              className="mt-4 w-full"
              disabled={busy}
              onClick={() => setGuestOpen(true)}
            >
              <HardDrive className="size-4" aria-hidden />
              {t("account.guest")}
            </Button>
            <p className="mt-1 text-center text-xs text-fg-subtle">{t("account.guestHint")}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-y-auto bg-canvas">
      {canGoBack && (
        <Button
          variant="ghost"
          size="sm"
          className="fixed start-3 top-3"
          onClick={() => setAuthOpen(false)}
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {t("account.back")}
        </Button>
      )}
      <main className="m-auto flex w-full max-w-[380px] flex-col px-6 py-10">
        {body}
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-sm border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
          >
            {error}
          </p>
        )}
      </main>
      <ConfirmDialog
        open={guestOpen}
        onOpenChange={setGuestOpen}
        title={t("account.guestConfirmTitle")}
        description={t("account.guestConfirmBody")}
        confirmLabel={t("account.guestConfirm")}
        cancelLabel={t("account.guestCancel")}
        onConfirm={continueAsGuest}
      />
    </div>
  );
}

function Panel({
  icon: Icon,
  title,
  children,
}: {
  icon?: typeof MailCheck;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface p-6 shadow-popover">
      {Icon && (
        <span className="mb-4 flex size-10 items-center justify-center rounded-md bg-accent-soft text-accent-text">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
      <h1 className="mb-2 font-display text-lg font-semibold text-fg">{title}</h1>
      {children}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="mt-3 first:mt-0">
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-fg-muted">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}

function ChoiceCard({
  selected,
  onSelect,
  icon: Icon,
  title,
  hint,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: typeof MailCheck;
  title: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex items-start gap-3 rounded-md border p-3 text-start transition-colors",
        selected ? "border-accent bg-accent-soft" : "border-line hover:bg-hover",
      )}
    >
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", selected ? "text-accent-text" : "text-fg-subtle")}
        aria-hidden
      />
      <span>
        <span className="block text-sm font-medium text-fg">{title}</span>
        <span className={cn("mt-0.5 block text-xs", selected ? "text-fg-muted" : "text-fg-subtle")}>
          {hint}
        </span>
      </span>
    </button>
  );
}
