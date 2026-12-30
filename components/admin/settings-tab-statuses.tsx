import type { StatusMeta } from "@/lib/queries/status-display";
import { StatusManager } from "./status-manager";

type Props = { statuses: StatusMeta[] };

export function SettingsTabStatuses({ statuses }: Props) {
  return (
    <div className="max-w-3xl">
      <h2 className="text-display-xs mb-2">Task Statuses</h2>
      <p className="text-body text-ink-subtle mb-6">
        Rename, recolour, reorder or hide statuses; existing tasks keep their value.
      </p>
      <StatusManager initial={statuses} />
    </div>
  );
}
