import { useEffect, useRef } from "react";
import { createBlockUpdateBatcher } from "../../../utils/batchBlockUpdates";
import { upsertBlock } from "../../../utils/mergePaperData";
import type { PaperBlock } from "../../../types/paper";

type SetBlocks = (paperId: string, update: (prev: PaperBlock[]) => PaperBlock[]) => void;

/** Batches streamed block updates into the library cache; disposed on unmount. */
export function useBlockUpdateBatcher(setBlocksInStore: SetBlocks) {
  const setBlocksRef = useRef(setBlocksInStore);
  setBlocksRef.current = setBlocksInStore;
  const blockBatcherRef = useRef<ReturnType<typeof createBlockUpdateBatcher> | null>(null);
  if (blockBatcherRef.current == null) {
    blockBatcherRef.current = createBlockUpdateBatcher((id, batch) => {
      setBlocksRef.current(id, (prev) => batch.reduce((acc, block) => upsertBlock(acc, block), prev));
    });
  }

  useEffect(() => {
    if (blockBatcherRef.current == null) {
      blockBatcherRef.current = createBlockUpdateBatcher((id, batch) => {
        setBlocksRef.current(id, (prev) => batch.reduce((acc, block) => upsertBlock(acc, block), prev));
      });
    }
    const batcher = blockBatcherRef.current;
    return () => {
      batcher.dispose();
      if (blockBatcherRef.current === batcher) blockBatcherRef.current = null;
    };
  }, []);

  return blockBatcherRef;
}
