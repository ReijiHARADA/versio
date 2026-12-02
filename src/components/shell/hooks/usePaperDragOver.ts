import { useEffect, useState, type RefObject } from "react";
import { usePaperDragStore } from "../../../stores/paperDragStore";

/** True while a library paper is being dragged with the pointer inside `ref`'s box. */
export function usePaperDragOver(ref: RefObject<HTMLElement | null>): boolean {
  const draggingPaperId = usePaperDragStore((state) => state.draggingPaperId);
  const pointerX = usePaperDragStore((state) => state.pointerX);
  const pointerY = usePaperDragStore((state) => state.pointerY);
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!draggingPaperId) {
      setOver(false);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setOver(pointerX >= rect.left && pointerX <= rect.right && pointerY >= rect.top && pointerY <= rect.bottom);
  }, [draggingPaperId, pointerX, pointerY, ref]);

  return over;
}
