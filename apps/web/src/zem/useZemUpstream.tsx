import { Switch } from "../components/ui/switch";
import { useProjects } from "../state/entities";
import { useZemFlag, useZemStore } from "./store";
import { upstreamKey, upstreamRepositoryKeys } from "./upstream";

/** Whether a row in a fork's upstream repository is hidden, and the switch that shows it. */
export function useZemUpstream() {
  const enabled = useZemFlag("hideUpstream");
  const show = useZemStore((state) => state.showUpstream);
  const update = useZemStore((state) => state.update);
  const projects = useProjects();
  const keys = enabled ? upstreamRepositoryKeys(projects) : new Set<string>();
  const hiding = enabled && !show && keys.size > 0;
  return {
    /** The page offers the switch: some project is a fork. */
    available: keys.size > 0,
    show,
    setShow: (next: boolean) => update({ showUpstream: next }),
    // A scope without a host is on the public host; match it on the repository alone.
    isHidden: (host: string | undefined, repository: string) =>
      hiding &&
      (host === undefined
        ? [...keys].some((key) => key.endsWith(` ${repository.toLowerCase()}`))
        : keys.has(upstreamKey(host, repository))),
    hiding,
  };
}

export function ZemUpstreamSwitch(props: {
  readonly label: string;
  readonly show: boolean;
  readonly onChange: (show: boolean) => void;
}) {
  return (
    <label
      className="flex items-center gap-2 text-xs font-normal text-muted-foreground"
      data-zem="upstream-switch"
    >
      <Switch
        checked={props.show}
        onCheckedChange={(checked) => props.onChange(Boolean(checked))}
        aria-label={props.label}
      />
      {props.label}
    </label>
  );
}
