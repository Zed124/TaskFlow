import type { SqlExecutor } from "@/db/executor";
import { createActivityService } from "@/features/activity/activity-service";
import { createCategoryService } from "@/features/categories/category-service";
import { createProjectService } from "@/features/projects/project-service";
import { createSearchService } from "@/features/search/search-service";
import { createStatsService } from "@/features/dashboard/stats-service";
import { createSettingsService } from "@/features/settings/settings-service";
import { createTaskService } from "@/features/tasks/task-service";
import { createTimerService } from "@/features/time-tracking/timer-service";
import { createAnalyticsService } from "@/features/analytics/analytics-service";
import { createNotificationService } from "@/features/notifications/notification-service";
import { createBackupService } from "@/features/backup/backup-service";
import { exportTasksCsv } from "@/features/backup/csv-export";
import { migrations } from "@/db/migrations";
import { systemClock, type Clock } from "@/lib/time";
import { createAccountStateService } from "@/features/account/account-state";

/**
 * Composition root (like DI registration in Program.cs). Every feature service is created here
 * from the same executor and clock, so tests can build the same graph on an in-memory DB.
 */
export function createServices(db: SqlExecutor, clock: Clock = systemClock) {
  return {
    settings: createSettingsService(db, clock),
    tasks: createTaskService(db, clock),
    projects: createProjectService(db, clock),
    categories: createCategoryService(db, clock),
    activity: createActivityService(db, clock),
    search: createSearchService(db),
    stats: createStatsService(db, clock),
    timer: createTimerService(db, clock),
    analytics: createAnalyticsService(db, clock),
    notifications: createNotificationService(db, clock),
    account: createAccountStateService(db),
    backup: {
      ...createBackupService(db, clock, {
        schemaVersion: migrations.at(-1)?.version ?? 0,
        appVersion: __APP_VERSION__,
      }),
      exportTasksCsv: () => exportTasksCsv(db),
    },
  };
}

export type Services = ReturnType<typeof createServices>;
