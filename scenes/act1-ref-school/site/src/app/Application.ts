import { mountStoryView } from "../scenes/StoryView";
import { bindLookInput } from "./LookInput";
import { config } from "../config";
import { nextStage, regionAt, type Stage, type FocusState } from "./story";
import { Soundscape } from "../audio/Soundscape";
import { World } from "../render/World";

export function startApplication(app: HTMLDivElement): () => void {
  app.innerHTML = `
 <div class="poster"></div><canvas aria-label="街道场景"></canvas>
 <div class="shade"></div>
 <header><span>此刻 <small>THE WARMTH OF EVERYDAY LIFE</small></span><button id="mute" aria-pressed="false">开启声音</button></header>
 <main id="overlay"></main>
 <aside class="caption" aria-live="polite"></aside>
 <div class="steam" aria-hidden="true"></div>
 <footer><span id="chapter">01 / 灰白日常</span><span>移动目光 · 看见生活</span></footer>`;
  const overlay = app.querySelector<HTMLElement>("#overlay")!;
  app.querySelector<HTMLElement>(".poster")!.style.backgroundImage =
    `url("${config.poster}")`;
  const caption = app.querySelector<HTMLElement>(".caption")!;
  const mute = app.querySelector<HTMLButtonElement>("#mute")!;
  const sound = new Soundscape();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let world: World | undefined;
  try {
    world = new World(app.querySelector("canvas")!);
  } catch {
    app.classList.add("image-mode");
  }
  let stage: Stage = "corridor";
  let started = false;
  let imageMode = !world;
  let elapsed = 0;
  let remaining = config.messages.length;
  let yaw = 0,
    pitch = 0;
  let focus: FocusState = { id: null, strength: 0 };
  let candidate: FocusState["id"] = null;
  let dwell = 0;
  let loading = false;
  let loadError = false;
  let frame = 0;
  let last = performance.now();
  let runtime = 0;
  const lifecycle = new AbortController();
  let disposed = false;
  app.querySelector("canvas")!.addEventListener(
    "webglcontextlost",
    (event) => {
      event.preventDefault();
      imageMode = true;
      app.classList.add("image-mode");
    },
    { signal: lifecycle.signal },
  );

  function renderUi(): void {
    app.dataset.stage = stage;
    app.classList.toggle("image-mode", imageMode);
    app.querySelector("#chapter")!.textContent = {
      corridor: "01 / 灰白日常",
      blackout: "02 / 黑屏",
      market: "03 / 人间烟火",
      ending: "04 / 回到此刻",
      complete: "尾声",
    }[stage];
    caption.textContent = "";
    mountStoryView(overlay, app, stage, started, remaining, reduced, {
      start() {
        started = true;
        void prepare();
        renderUi();
      },
      dismiss() {
        remaining--;
        if (!remaining) advance();
        else
          overlay.querySelector(".phone-top span")!.textContent =
            `${remaining * 3}%`;
      },
      advance,
      retry() {
        void prepare();
      },
      fallback() {
        imageMode = true;
        advance();
      },
      restart() {
        stage = "corridor";
        remaining = config.messages.length;
        elapsed = runtime = yaw = pitch = dwell = 0;
        focus = { id: null, strength: 0 };
        candidate = null;
        renderUi();
      },
    });
    updateLoading();
  }

  function advance(): void {
    if (stage === "ending") sound.end();
    stage = nextStage(stage);
    elapsed = 0;
    focus = { id: null, strength: 0 };
    renderUi();
  }
  function updateLoading(): void {
    const status = overlay.querySelector("#load-status");
    if (status)
      status.textContent = loadError
        ? "场景暂时未能载入，可以重试或使用图片。"
        : loading
          ? "正在准备街道…"
          : "抬起头，听见街道。";
    const retry = overlay.querySelector<HTMLButtonElement>("#retry");
    if (retry) {
      retry.disabled = loading;
      retry.hidden = !loadError;
    }
  }
  async function prepare(): Promise<void> {
    if (!world || loading || world.ready) return;
    loading = true;
    loadError = false;
    updateLoading();
    try {
      await world.load();
    } catch {
      loadError = true;
    } finally {
      loading = false;
      updateLoading();
    }
  }
  mute.addEventListener(
    "click",
    async () => {
      try {
        await sound.start();
        sound.muted = mute.getAttribute("aria-pressed") === "true";
        mute.setAttribute("aria-pressed", String(!sound.muted));
        mute.textContent = sound.muted ? "开启声音" : "声音已开启";
      } catch {
        mute.textContent = "声音暂不可用";
      }
    },
    { signal: lifecycle.signal },
  );
  bindLookInput(
    () => stage === "market",
    () => ({ yaw, pitch }),
    (x, y) => {
      yaw = x;
      pitch = y;
    },
    lifecycle.signal,
  );
  function tick(now: number): void {
    if (disposed) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    elapsed += dt;
    runtime += dt;
    if (
      stage === "blackout" &&
      elapsed >= config.blackoutSeconds &&
      (world?.ready || imageMode)
    )
      advance();
    if (stage === "market") {
      const id = regionAt(yaw);
      if (id !== candidate) {
        candidate = id;
        dwell = 0;
      }
      dwell += dt;
      focus = {
        id: dwell >= config.dwellSeconds ? candidate : null,
        strength: Math.min(1, Math.max(0, (dwell - config.dwellSeconds) * 2)),
      };
      const subtitle = focus.id
        ? `${config.regions[focus.id].title}  /  ${config.regions[focus.id].subtitle}`
        : "";
      if (caption.textContent !== subtitle) caption.textContent = subtitle;
      app.style.setProperty("--look", `${yaw * 40}px`);
    }
    sound.update(focus, stage === "market");
    world?.render(
      stage === "market" && !imageMode,
      yaw,
      pitch,
      focus,
      dt,
      runtime,
      reduced,
      elapsed,
    );
    frame = requestAnimationFrame(tick);
  }
  window.addEventListener("resize", () => world?.resize(), {
    signal: lifecycle.signal,
  });
  document.addEventListener(
    "visibilitychange",
    () => {
      cancelAnimationFrame(frame);
      if (document.hidden) sound.pause();
      else {
        sound.resume();
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    },
    { signal: lifecycle.signal },
  );
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    lifecycle.abort();
    cancelAnimationFrame(frame);
    sound.dispose();
    world?.dispose();
    overlay.replaceChildren();
  }
  window.addEventListener(
    "pagehide",
    (event) => {
      if (!event.persisted) dispose();
    },
    { signal: lifecycle.signal },
  );
  renderUi();
  frame = requestAnimationFrame(tick);
  return dispose;
}
