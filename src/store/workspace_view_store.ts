import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export const useWorkspaceView = create<{
  legacy: boolean;
  toggle: () => void;
}>()(
  persist(
    (set) => ({
      legacy: false,
      toggle: () => set((state) => ({ legacy: !state.legacy })),
    }),
    {
      name: "platform-reference-view",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
