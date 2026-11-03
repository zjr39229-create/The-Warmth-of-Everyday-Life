import { config } from "../config";

/** Bind once; the application abort signal releases all listeners on disposal. */
export function bindLookInput(
  enabled: () => boolean,
  getLook: () => { yaw: number; pitch: number },
  onChange: (yaw: number, pitch: number) => void,
  signal: AbortSignal,
): void {
  let pointer: { x: number; y: number } | null = null;
  function setLook(x: number, y: number): void {
    const yaw = Math.max(-config.yawLimit, Math.min(config.yawLimit, x));
    const pitch = Math.max(-config.pitchLimit, Math.min(config.pitchLimit, y));
    onChange(yaw, pitch);
  }
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (enabled() && !(event.target as HTMLElement).closest("button"))
        pointer = { x: event.clientX, y: event.clientY };
    },
    { signal },
  );
  window.addEventListener(
    "pointerup",
    () => {
      pointer = null;
    },
    { signal },
  );
  window.addEventListener(
    "pointercancel",
    () => {
      pointer = null;
    },
    { signal },
  );
  window.addEventListener(
    "pointermove",
    (event) => {
      if (!enabled() || (event.target as HTMLElement).closest("button")) return;
      if (event.pointerType === "mouse")
        setLook(
          (0.5 - event.clientX / innerWidth) * 0.32,
          (0.5 - event.clientY / innerHeight) * 0.2,
        );
      else if (pointer) {
        setLook(
          getLook().yaw + (pointer.x - event.clientX) * 0.001,
          getLook().pitch + (pointer.y - event.clientY) * 0.001,
        );
        pointer = { x: event.clientX, y: event.clientY };
      }
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (!enabled() || !event.key.startsWith("Arrow")) return;
      event.preventDefault();
      setLook(
        getLook().yaw +
          (event.key === "ArrowLeft"
            ? 0.03
            : event.key === "ArrowRight"
              ? -0.03
              : 0),
        getLook().pitch +
          (event.key === "ArrowUp"
            ? 0.03
            : event.key === "ArrowDown"
              ? -0.03
              : 0),
      );
    },
    { signal },
  );
}
