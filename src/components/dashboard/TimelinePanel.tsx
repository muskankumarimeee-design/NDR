"use client";

import { CheckCircle2, Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, StatusBadge } from "@/components/ui/primitives";
import { formatISTDate } from "@/lib/utils";
import { NdrItem } from "./NdrTable";

export function TimelinePanel({ item }: { item: NdrItem | null }) {
  if (!item) {
    return (
      <Card>
        <CardContent className="flex h-72 items-center justify-center text-sm text-slate-500">
          Select &quot;Timeline&quot; on any shipment in the NDR Queue to view its full lifecycle.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Shipment Timeline — {item.awb}</CardTitle>
          <p className="mt-0.5 text-xs text-slate-500">
            {item.shipment.brandName} · {item.reasonCode.replace(/_/g, " ")}
          </p>
        </div>
        <StatusBadge status={item.status} />
      </CardHeader>
      <CardContent>
        {item.shipment.timeline.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No timeline events recorded yet.
          </div>
        ) : (
          <ol className="relative ml-3 border-l border-slate-200 space-y-5">
            {item.shipment.timeline.map((ev) => (
              <li key={ev.id} className="ml-6">
                <span className="absolute -left-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-white ring-2 ring-slate-200">
                  {ev.eventType === "FINAL_OUTCOME" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Clock className="h-3 w-3 text-slate-500" />
                  )}
                </span>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-slate-900">{ev.title}</h4>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    {ev.actor}
                  </span>
                </div>
                {ev.description && (
                  <p className="mt-1 text-xs text-slate-600">{ev.description}</p>
                )}
                <time className="mt-1 block text-[11px] text-slate-400">
                  {formatISTDate(ev.occurredAt)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
