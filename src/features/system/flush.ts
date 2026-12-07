import type { QueryClient } from "@tanstack/react-query";

/**
 * Commits whatever is being edited (editors save on blur) and waits for in-flight writes to
 * finish (bounded). Run before the process ends: quitting, or installing an update.
 */
export async function flushEdits(queryClient: QueryClient): Promise<void> {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  const deadline = Date.now() + 2500;
  // Give blur handlers a tick to start their mutations.
  await new Promise((r) => setTimeout(r, 50));
  while (queryClient.isMutating() > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 50));
  }
}
