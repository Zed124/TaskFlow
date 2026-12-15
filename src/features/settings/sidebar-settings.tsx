import { useTranslation } from "react-i18next";
import { canHideNavItem, navItems, navSections } from "@/app/navigation";
import { Switch } from "@/components/ui/switch";
import { Row, Section } from "./settings-rows";
import { useSetting } from "./use-settings";

/** Settings → Sidebar: icons-only mode and which tabs are shown. */
export function SidebarSettings() {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useSetting("ui.sidebarCollapsed");
  const [hidden, setHidden] = useSetting("ui.hiddenNav");

  return (
    <Section id="sidebar" title={t("settings.sidebar.title")}>
      <Row
        label={t("settings.sidebar.collapsed")}
        hint={t("settings.sidebar.collapsedHint")}
        htmlFor="sidebar-collapsed"
      >
        <Switch id="sidebar-collapsed" checked={collapsed} onCheckedChange={setCollapsed} />
      </Row>
      <div className="py-3">
        <p className="text-sm text-fg">{t("settings.sidebar.tabs")}</p>
        <p className="mt-0.5 text-xs text-fg-subtle">{t("settings.sidebar.tabsHint")}</p>
        <div className="mt-3 grid gap-x-6 sm:grid-cols-2">
          {navSections.map((section) =>
            navItems
              .filter((item) => item.section === section.id)
              .map((item) => {
                const Icon = item.icon;
                const id = `sidebar-tab-${item.id}`;
                const fixed = !canHideNavItem(item);
                return (
                  <div key={item.id} className="flex h-9 items-center gap-2.5">
                    <Icon className="size-4 text-fg-subtle" strokeWidth={1.75} aria-hidden />
                    <label htmlFor={id} className="min-w-0 flex-1 truncate text-sm text-fg">
                      {t(item.labelKey)}
                      {fixed && (
                        <span className="ms-2 text-xs text-fg-subtle">
                          {t("settings.sidebar.dashboardFixed")}
                        </span>
                      )}
                    </label>
                    <Switch
                      id={id}
                      checked={fixed || !hidden.includes(item.id)}
                      disabled={fixed}
                      onCheckedChange={(shown) =>
                        setHidden(
                          shown ? hidden.filter((h) => h !== item.id) : [...hidden, item.id],
                        )
                      }
                    />
                  </div>
                );
              }),
          )}
        </div>
      </div>
    </Section>
  );
}
