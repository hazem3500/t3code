/**
 * Oz Lab project logos: a project's logo from the Board's icon set. The letter tile holds the spot until the logo has
 * loaded, at the same size, so nothing moves; a logo that loaded once shows at once afterwards.
 */
import { useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";

import { zemProjectLogoUrl, type ZemLogoProject } from "./projectLogos";
import { useZemFlag } from "./store";

const loaded = new Set<string>();

/** The bundled logo for the first of these projects that has one, when the beta is on. */
export function useZemProjectLogoUrl(projects: ReadonlyArray<ZemLogoProject>): string | null {
  const on = useZemFlag("projectLogos");
  if (!on) return null;
  for (const project of projects) {
    const url = zemProjectLogoUrl(project);
    if (url) return url;
  }
  return null;
}

export function ZemProjectLogo({
  src,
  className,
  placeholder,
}: {
  readonly src: string;
  readonly className?: string | undefined;
  readonly placeholder: ReactNode;
}) {
  const [ready, setReady] = useState(() => loaded.has(src));
  const markReady = () => {
    loaded.add(src);
    setReady(true);
  };
  const [failed, setFailed] = useState(false);
  if (failed) return placeholder;
  return (
    <>
      {ready ? null : placeholder}
      <img
        src={src}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        data-zem="project-logo"
        hidden={!ready}
        ref={(node) => {
          if (node?.complete && node.naturalWidth > 0 && !ready) markReady();
        }}
        onLoad={ready ? undefined : markReady}
        onError={() => setFailed(true)}
        className={cn(
          "size-3.5 shrink-0 rounded-[25%] bg-white object-contain select-none",
          // The source set bakes a dark tile behind white marks. Transparent dark marks use white here.
          "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/15",
          ready ? null : "hidden",
          className,
        )}
      />
    </>
  );
}
