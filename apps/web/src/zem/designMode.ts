/**
 * Oz Lab: the one door into Design mode. The side view calls `openDesignMode(target)`; Design
 * mode registers itself with `registerDesignMode` when it lands. Until then the side view's own
 * fallback (the image viewer, or the preview page) answers.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

export type DesignTarget =
  | {
      readonly kind: "image";
      readonly threadRef: ScopedThreadRef;
      readonly src: string;
      readonly name: string;
    }
  | { readonly kind: "preview"; readonly threadRef: ScopedThreadRef; readonly url: string };

export type DesignModeHandler = (target: DesignTarget) => void;

let designMode: DesignModeHandler | null = null;
let fallback: DesignModeHandler | null = null;

/** Design mode calls this once it can open a target; returns the way to unregister. */
export function registerDesignMode(handler: DesignModeHandler): () => void {
  designMode = handler;
  return () => {
    if (designMode === handler) designMode = null;
  };
}

/** What opens a target while Design mode is absent; the side view sets it while it is on screen. */
export function registerDesignModeFallback(handler: DesignModeHandler): () => void {
  fallback = handler;
  return () => {
    if (fallback === handler) fallback = null;
  };
}

export function openDesignMode(target: DesignTarget): void {
  (designMode ?? fallback)?.(target);
}

/** The side view's own way to open a target, for what Design mode does not handle itself. */
export function openDesignTargetPlainly(target: DesignTarget): void {
  fallback?.(target);
}
