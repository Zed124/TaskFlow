import { create } from "zustand";
import type { CreateTaskInput } from "@/domain/task";

/** Ephemeral UI state shared across pages (never persisted, never holds DB data). */
interface UiState {
  createTask: { open: boolean; defaults: Partial<CreateTaskInput> };
  openCreateTask: (defaults?: Partial<CreateTaskInput>) => void;
  closeCreateTask: () => void;
  searchOpen: boolean;
  createProjectOpen: boolean;
  setCreateProjectOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  /** The sign-in screen, opened from Settings (guest) or to sign in again. */
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  createTask: { open: false, defaults: {} },
  openCreateTask: (defaults = {}) => set({ createTask: { open: true, defaults } }),
  closeCreateTask: () => set((s) => ({ createTask: { ...s.createTask, open: false } })),
  searchOpen: false,
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  createProjectOpen: false,
  setCreateProjectOpen: (createProjectOpen) => set({ createProjectOpen }),
  authOpen: false,
  setAuthOpen: (authOpen) => set({ authOpen }),
}));
