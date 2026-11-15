"use client";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { DeleteClientButton, EditClientDialog, RenewClientDialog } from "@/app/(app)/clients/client-form";
import type { ClientOverview } from "@/lib/supabase/types";

const STATUS_TONE = { active: "success", paused: "warning", ended: "neutral" } as const;

export function ClientHeader({
  client,
  coaches,
  renewalCount,
}: {
  client: ClientOverview;
  coaches: { id: string; full_name: string | null }[];
  renewalCount: number;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-3">
        <Avatar name={client.full_name} size={48} />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-text-0">{client.full_name}</h1>
            <Badge tone={STATUS_TONE[client.status]}>{client.status}</Badge>
            {renewalCount > 0 && (
              <Badge tone="info">
                Renewed {renewalCount}×
              </Badge>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {client.tags.map((t) => (
              <Badge key={t} tone="accent">
                {t}
              </Badge>
            ))}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <RenewClientDialog clientId={client.id} renewalCount={renewalCount} />
        <EditClientDialog client={client} coaches={coaches} />
        <DeleteClientButton clientId={client.id} clientName={client.full_name} />
      </div>
    </div>
  );
}
