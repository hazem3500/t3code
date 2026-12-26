/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { NetworkIcon } from "lucide-react";

import { SidebarMenuButton, SidebarMenuItem } from "../../components/ui/sidebar";
import { useZemFlag } from "../store";
import { setFleetCanvasOpen, useFleetCanvasOpen } from "./open";

export function FleetEntry({ onOpen }: { onOpen?: () => void }) {
  const enabled = useZemFlag("fleetCanvas");
  const open = useFleetCanvasOpen();
  if (!enabled) return null;
  return (
    <SidebarMenuItem className="shrink-0">
      <SidebarMenuButton
        data-zem="fleet-entry"
        aria-label="Fleet canvas"
        aria-pressed={open}
        title="Fleet canvas"
        size="icon"
        onClick={() => {
          setFleetCanvasOpen();
          onOpen?.();
        }}
      >
        <NetworkIcon />
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
