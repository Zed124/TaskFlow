/**
 * Which desktop OS the app runs on, for shortcut labels and wording.
 * TaskFlow ships for Windows and macOS; anything that isn't a Mac is treated like Windows.
 */
export const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** The shortcut modifier: ⌘ (Command) on a Mac, Ctrl elsewhere. */
export function isModKey(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

const MAC_KEYS: Record<string, string> = {
  Ctrl: "⌘",
  Alt: "⌥",
  Shift: "⇧",
  Enter: "↩",
};

/** How a key is labeled in hints: <Kbd keys={["Ctrl", "K"]} /> shows ⌘ K on a Mac. */
export function keyLabel(key: string): string {
  return IS_MAC ? (MAC_KEYS[key] ?? key) : key;
}

/**
 * Words that differ per OS, available in every UI string as {{mod}}, {{os}}, {{tray}},
 * {{device}} and {{notificationSettings}}.
 */
export const platformWords = IS_MAC
  ? {
      mod: "⌘",
      os: "macOS",
      tray: "menu bar",
      device: "Mac",
      notificationSettings: "System Settings → Notifications",
    }
  : {
      mod: "Ctrl",
      os: "Windows",
      tray: "tray",
      device: "PC",
      notificationSettings: "Settings → System → Notifications",
    };
