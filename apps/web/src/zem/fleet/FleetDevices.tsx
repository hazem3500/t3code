/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { useAtomValue } from "@effect/atom-react";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useRef, useState } from "react";

import { needsDeviceSetup } from "../../components/chat/useRightPanelActions";
import { DeviceStreamView } from "../../components/device/DeviceStreamView";
import { terminalThemeFromApp } from "../../components/ThreadTerminalDrawer";
import { useStableCallback } from "../../hooks/useStableCallback";
import { ensureLocalApi } from "../../localApi";
import { useDeviceState } from "../../state/device";
import { useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { attachedTerminalSessionAtom } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { GhosttyTerminalSurface } from "@t3tools/terminal-ghostty/surface";
import { readSince } from "./resources";

const TERMINAL_THREAD = "fleet-terminal";

export function useFleetDevice(environmentId: EnvironmentId | null) {
  const { state, loaded } = useDeviceState(environmentId);
  if (!loaded || needsDeviceSetup(state, null)) return null;
  return state.devices.find((d) => d.booted) ?? null;
}

export function useFleetTerminalAccess(environmentId: EnvironmentId | null) {
  return useEnvironmentScope(environmentId, AuthTerminalOperateScope);
}

export function TerminalTile({
  environmentId,
  cwd,
  terminalId,
  threadId = TERMINAL_THREAD,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  terminalId: string;
  threadId?: string | undefined;
}) {
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const resize = useAtomCommand(terminalEnvironment.resize, { reportFailure: false });
  const close = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const [surface, setSurface] = useState<GhosttyTerminalSurface | null>(null);
  const [error, setError] = useState<string | null>(null);
  const written = useRef(0);
  const target = { threadId, terminalId };
  const session = useAtomValue(attachedTerminalSessionAtom(environmentId, target));

  const send = useStableCallback((data: string) => {
    void write({ environmentId, input: { ...target, data } });
  });
  const fit = useStableCallback((cols: number, rows: number) => {
    void resize({ environmentId, input: { ...target, cols, rows } });
  });

  const openPty = useStableCallback((pty: { threadId: string; terminalId: string }) =>
    open({ environmentId, input: { ...pty, cwd } }),
  );
  const closePty = useStableCallback((pty: { threadId: string; terminalId: string }) => {
    void close({ environmentId, input: { ...pty, deleteHistory: true } });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the shell PTY on mount and closes it on unmount
  useEffect(() => {
    let cancelled = false;
    const pty = { threadId, terminalId };
    void openPty(pty).then((result) => {
      if (!cancelled && result._tag !== "Success") setError("Terminal could not start.");
    });
    return () => {
      cancelled = true;
      closePty(pty);
    };
  }, [terminalId, threadId, openPty, closePty]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes new PTY output into the imperative Ghostty surface
  useEffect(() => {
    if (!surface) return;
    const { chunks, nextOffset } = session.output;
    const first = chunks[0]?.startOffset ?? nextOffset;
    if (first > written.current) surface.resetAndWrite(chunks.map((c) => c.data).join(""));
    else {
      const delta = readSince(chunks, written.current);
      if (delta) surface.write(delta);
    }
    written.current = nextOffset;
  }, [surface, session.output]);

  const mount = (element: HTMLDivElement) => {
    let disposed = false;
    let created: GhosttyTerminalSurface | null = null;
    void GhosttyTerminalSurface.create(element, {
      theme: terminalThemeFromApp(element),
      font: { size: 12 },
      onData: send,
      onBinary: send,
      onReply: send,
      onResize: fit,
      onSelectionChange: () => {},
      beforeKey: (event) => event.key !== "Tab",
      onLinkActivate: (url) => {
        if (/^https?:\/\//i.test(url))
          void ensureLocalApi()
            .shell.openExternal(url)
            .catch(() => {});
      },
    })
      .then((terminal) => {
        if (disposed) {
          terminal.dispose();
          return;
        }
        created = terminal;
        written.current = 0;
        setSurface(terminal);
      })
      .catch(() => setError("Terminal could not load."));
    return () => {
      disposed = true;
      created?.dispose();
      setSurface(null);
    };
  };

  return (
    <div className="flex h-full flex-col">
      <div ref={mount} aria-label="Terminal" className="relative min-h-0 flex-1 overflow-hidden" />
      {error && (
        <p className="p-2 text-destructive text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function DeviceTile({ environmentId }: { environmentId: EnvironmentId }) {
  const device = useFleetDevice(environmentId);
  if (!device) return <p className="p-3 text-muted-foreground text-sm">No device is running.</p>;
  return (
    <DeviceStreamView
      environmentId={environmentId}
      platform={device.platform}
      deviceId={device.id}
      hostId={device.hostId}
      deviceName={device.name}
      deviceDescription={device.version}
      visible
    />
  );
}
