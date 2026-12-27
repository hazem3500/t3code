/**
 * Oz Lab Stage: a bot's own OpenMausBot character, drawn by its real engine (public/zem/oz-faces.js,
 * loaded once on first use). It moves only while the bot works or waits on you; otherwise it holds still.
 */
import { useEffect, useEffectEvent, useRef } from "react";

import type { ZemFleetState } from "../omb";

export type FaceMood = "idle" | "thinking" | "working" | "waiting" | "happy" | "done" | "blocked";

interface MountedFace {
  set(face: FaceMood): void;
  destroy(): void;
}

interface OzFaces {
  mountFace(
    host: HTMLElement,
    options: { body?: string; color?: string; face?: FaceMood; label?: string; follow?: boolean },
  ): MountedFace;
}

let loading: Promise<OzFaces> | null = null;

function loadFaces(): Promise<OzFaces> {
  const ready = (globalThis as { OzFaces?: OzFaces }).OzFaces;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<OzFaces>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/zem/oz-faces.js";
    script.async = true;
    script.onload = () => {
      const faces = (globalThis as { OzFaces?: OzFaces }).OzFaces;
      if (faces) return resolve(faces);
      loading = null;
      reject(new Error("Bot faces did not load"));
    };
    script.onerror = () => {
      loading = null;
      reject(new Error("Bot faces did not load"));
    };
    document.head.append(script);
  });
  return loading;
}

/** What a fleet state looks like on the face: busy bots move, quiet ones rest. */
export function moodOf(state: ZemFleetState): FaceMood {
  if (state === "working") return "working";
  if (state === "waiting") return "waiting";
  if (state === "stuck") return "blocked";
  return "idle";
}

export function BotFace({
  body,
  color,
  mood,
  size,
  label,
  className,
  follow = false,
}: {
  body: string | null | undefined;
  color: string | null | undefined;
  mood: FaceMood;
  size: number;
  label: string;
  className?: string;
  /** Eyes follow the pointer; off by default because each following face listens to every mouse move. */
  follow?: boolean;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const face = useRef<MountedFace | null>(null);
  const currentMood = useEffectEvent(() => mood);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mounts the bot's drawing engine into its own element
  useEffect(() => {
    let cancelled = false;
    void loadFaces().then((faces) => {
      if (cancelled || host.current === null) return;
      face.current = faces.mountFace(host.current, {
        ...(body ? { body } : {}),
        ...(color ? { color } : {}),
        face: currentMood(),
        label,
        follow,
      });
    });
    return () => {
      cancelled = true;
      face.current?.destroy();
      face.current = null;
    };
  }, [body, color, label, follow]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands a new mood to the mounted engine
  useEffect(() => {
    face.current?.set(mood);
  }, [mood]);
  return (
    <span
      ref={host}
      data-zem="bot-face"
      className={className}
      style={{ width: size, height: size, display: "inline-block", flex: "none" }}
    />
  );
}
