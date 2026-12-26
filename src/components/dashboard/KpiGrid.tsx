"use client";

import {
  Activity,
  CheckCircle2,
  Clock,
  IndianRupee,
  MessageSquare,
  PackageX,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import { Card } from "@/components/ui/primitives";

export interface KpiData {
  totalNdrs: number;
  customersContacted: number;
  conversationsActive: number;
  successfullyRescued: number;
  rtoConfirmed: number;
  rescueRate: number;
  medianResolutionMins: number;
  estimatedCostPerRescue: number;
  estimatedRtoSavingsInr: number;
}

export function KpiGrid({ kpis }: { kpis: KpiData }) {
  const cards = [
    {
      label: "Total NDRs",
      value: kpis.totalNdrs.toLocaleString("en-IN"),
      icon: PackageX,
      sub: "Ingested from TMS",
    },
    {
      label: "Customers Contacted",
      value: kpis.customersContacted.toLocaleString("en-IN"),
      icon: MessageSquare,
      sub: "WhatsApp rescue initiated",
    },
    {
      label: "Conversations Active",
      value: kpis.conversationsActive.toLocaleString("en-IN"),
      icon: Activity,
      sub: "Awaiting customer or ops",
    },
    {
      label: "Successfully Rescued",
      value: kpis.successfullyRescued.toLocaleString("en-IN"),
      icon: CheckCircle2,
      sub: `Est. ₹${kpis.estimatedRtoSavingsInr.toLocaleString("en-IN")} RTO saved`,
    },
    {
      label: "RTO Confirmed",
      value: kpis.rtoConfirmed.toLocaleString("en-IN"),
      icon: RotateCcw,
      sub: "Confirmed return to origin",
    },
    {
      label: "Rescue Rate",
      value: `${kpis.rescueRate}%`,
      icon: TrendingUp,
      sub: "Rescued / terminal outcomes",
    },
    {
      label: "Median Resolution Time",
      value: `${kpis.medianResolutionMins} min`,
      icon: Clock,
      sub: "NDR to TMS write-back",
    },
    {
      label: "Est. Cost Per Rescue",
      value: `₹${kpis.estimatedCostPerRescue.toFixed(2)}`,
      icon: IndianRupee,
      sub: "AI + messaging blended",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => {
        const Icon = c.icon;
        return (
          <Card key={c.label} className="p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">{c.label}</p>
                <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
                  {c.value}
                </p>
                <p className="mt-1 text-xs text-slate-500">{c.sub}</p>
              </div>
              <div className="rounded-lg bg-slate-100 p-2 text-slate-700">
                <Icon className="h-4 w-4" />
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
