import { create } from "zustand";

/** A request to show a block in a paper (a citation link in a note). The Reader showing that paper takes it. */
type ReaderJumpState = {
  jump: { paperId: string; blockId: string; nonce: number } | null;
  requestJump: (paperId: string, blockId: string) => void;
  clearJump: (nonce: number) => void;
};

export const useReaderJump = create<ReaderJumpState>()((set, get) => ({
  jump: null,
  requestJump: (paperId, blockId) => set({ jump: { paperId, blockId, nonce: (get().jump?.nonce ?? 0) + 1 } }),
  clearJump: (nonce) => {
    if (get().jump?.nonce === nonce) set({ jump: null });
  },
}));
