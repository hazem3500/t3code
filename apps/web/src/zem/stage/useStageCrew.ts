/**
 * Oz Lab Stage: the live team from OpenMausBot, read through the paired bridge. No bridge or no
 * pairing means no team on screen, never a made-up one.
 */
import { useEffect, useEffectEvent, useState } from "react";

import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import { type ZemFleetBot, zemOmb } from "../omb";
import { useZemOmbBridge } from "../ZemCos";

export interface StageCrew {
  readonly base: string | null;
  readonly chief: ZemFleetBot | null;
  readonly others: readonly ZemFleetBot[];
}

const POLL_MS = 20_000;

export function useStageCrew(): StageCrew {
  const environmentUrl = useEnvironmentHttpBaseUrl(usePrimaryEnvironmentId());
  const bridge = useZemOmbBridge([environmentUrl]);
  const base = bridge.health?.paired === true ? bridge.base : null;
  const [bots, setBots] = useState<readonly ZemFleetBot[]>([]);

  const load = useEffectEvent(() => {
    if (!base || document.visibilityState !== "visible") return;
    void zemOmb
      .fleet(base)
      .then((fleet) => setBots(fleet.bots))
      .catch(() => {});
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls OpenMausBot for the team's state while paired
  useEffect(() => {
    if (!base) return;
    load();
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [base]);

  const shown = base ? bots : [];
  return {
    base,
    chief: shown.find((bot) => bot.chiefOfStaff === true) ?? null,
    others: shown.filter((bot) => bot.chiefOfStaff !== true),
  };
}
