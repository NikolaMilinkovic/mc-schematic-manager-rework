import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent,
} from "react";

export function useHoldSelection(
  onSelect: () => void,
  disabled: boolean,
  scope: string,
) {
  const current = useRef({ onSelect, disabled });
  const gesture = useRef({
    timer: null as number | null,
    x: 0,
    y: 0,
    suppressClick: false,
    touch: false,
  });
  useLayoutEffect(() => {
    current.current = { onSelect, disabled };
  }, [onSelect, disabled]);
  const cancel = useCallback(() => {
    if (gesture.current.timer !== null)
      window.clearTimeout(gesture.current.timer);
    gesture.current.timer = null;
  }, []);
  const cancelGesture = useCallback(() => {
    if (gesture.current.timer !== null) gesture.current.suppressClick = true;
    cancel();
  }, [cancel]);
  useLayoutEffect(() => cancel, [scope, disabled, cancel]);
  useEffect(() => {
    const cancelMultiTouch = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) cancelGesture();
    };
    window.addEventListener("scroll", cancelGesture, true);
    window.addEventListener("pointerdown", cancelMultiTouch, true);
    window.addEventListener("pointerup", cancel);
    window.addEventListener("pointercancel", cancelGesture);
    return () => {
      cancel();
      window.removeEventListener("scroll", cancelGesture, true);
      window.removeEventListener("pointerdown", cancelMultiTouch, true);
      window.removeEventListener("pointerup", cancel);
      window.removeEventListener("pointercancel", cancelGesture);
    };
  }, [cancel, cancelGesture]);

  return {
    cancel,
    isTouchPress: () => gesture.current.touch,
    consumeClick: (detail: number) => {
      const suppress = detail !== 0 && gesture.current.suppressClick;
      gesture.current.suppressClick = false;
      return suppress;
    },
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (!event.isPrimary) {
          cancelGesture();
          return;
        }
        cancel();
        gesture.current.suppressClick = false;
        gesture.current.touch = event.pointerType === "touch";
        const control =
          event.target instanceof Element
            ? event.target.closest("button, a, input, label, [role='checkbox']")
            : null;
        if (control && control !== event.currentTarget) return;
        if (event.button !== 0 || !event.isPrimary || current.current.disabled)
          return;
        gesture.current.x = event.clientX;
        gesture.current.y = event.clientY;
        gesture.current.timer = window.setTimeout(() => {
          gesture.current.timer = null;
          if (current.current.disabled) return;
          gesture.current.suppressClick = true;
          current.current.onSelect();
        }, 400);
      },
      onPointerUp: cancel,
      onPointerCancel: cancelGesture,
      onPointerLeave: cancelGesture,
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (
          Math.hypot(
            event.clientX - gesture.current.x,
            event.clientY - gesture.current.y,
          ) > 10
        )
          cancelGesture();
      },
    },
  };
}
