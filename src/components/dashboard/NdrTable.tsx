"use client";

import { MessageSquare, Play, Search, Clock } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, StatusBadge } from "@/components/ui/primitives";

export interface NdrItem {
  id: string;
  awb: string;
  reasonCode: string;
  status: string;
  assignedOperator: string | null;
  ndrCreatedAt: string;
  shipment: {
    brandName: string;
    paymentMode: string;
    codAmount: number;
    customer: {
      name: string;
      phoneMasked: string;
      preferredLanguage: string;
    };
    timeline: Array<{
      id: string;
      eventType: string;
      title: string;
      description: string | null;
      actor: string;
      occurredAt: string;
    }>;
  };
  conversations: Array<{
    id: string;
    status: string;
    language: string;
    humanTakeover: boolean;
    outcome: {
      actionType: string;
      reattemptDate: string | null;
      reattemptSlot: string | null;
    } | null;
  }>;
}

export function NdrTable({
  items,
  loading,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  reasonFilter,
  onReasonFilterChange,
  sourceFilter,
  onSourceFilterChange,
  page,
  totalPages,
  totalItems,
  onPageChange,
  onStartConversation,
  onSelectConversation,
  onSelectTimeline,
}: {
  items: NdrItem[];
  loading: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  reasonFilter: string;
  onReasonFilterChange: (val: string) => void;
  sourceFilter: string;
  onSourceFilterChange: (val: string) => void;
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (p: number) => void;
  onStartConversation: (awb: string) => void;
  onSelectConversation: (conversationId: string) => void;
  onSelectTimeline: (item: NdrItem) => void;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>NDR Shipment Queue</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search AWB, brand, customer..."
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
            />
          </div>
          <select
            value={sourceFilter}
            onChange={(e) => onSourceFilterChange(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">All NDRs</option>
            <option value="PILOT">Synced Brands (Hide Eval)</option>
            <option value="EVAL">Eval Runs Only</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="OPEN">OPEN</option>
            <option value="CONTACTED">CONTACTED</option>
            <option value="IN_PROGRESS">IN PROGRESS</option>
            <option value="RESCUED">RESCUED</option>
            <option value="RTO_CONFIRMED">RTO CONFIRMED</option>
            <option value="OPTED_OUT">OPTED OUT</option>
            <option value="ESCALATED">ESCALATED</option>
          </select>
          <select
            value={reasonFilter}
            onChange={(e) => onReasonFilterChange(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          >
            <option value="ALL">All Failure Reasons</option>
            <option value="CUSTOMER_NOT_REACHABLE">CUSTOMER NOT REACHABLE</option>
            <option value="ADDRESS_ISSUE">ADDRESS ISSUE</option>
            <option value="FUTURE_DELIVERY_REQUESTED">FUTURE DELIVERY REQUESTED</option>
            <option value="CUSTOMER_REFUSED">CUSTOMER REFUSED</option>
            <option value="COD_NOT_READY">COD NOT READY</option>
          </select>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Loading NDR shipments...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No NDR shipments match your filters. Click &quot;Sync TMS NDRs&quot; to fetch live sandbox events.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-medium">AWB</th>
                  <th className="px-4 py-3 font-medium">Brand</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Failure Reason</th>
                  <th className="px-4 py-3 font-medium">Language</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Assigned Operator</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const conv = item.conversations[0];
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-medium text-slate-900">
                        {item.awb}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {item.shipment.brandName}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {item.shipment.customer.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.shipment.customer.phoneMasked}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {item.reasonCode.replace(/_/g, " ")}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          {conv?.language ?? item.shipment.customer.preferredLanguage}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {item.assignedOperator ?? "AI Agent"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onSelectTimeline(item)}
                          >
                            <Clock className="h-3 w-3" />
                            Timeline
                          </Button>
                          {conv ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => onSelectConversation(conv.id)}
                            >
                              <MessageSquare className="h-3 w-3" />
                              Chat
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => onStartConversation(item.awb)}
                            >
                              <Play className="h-3 w-3" />
                              Start Rescue
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {totalItems > 0 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
            <span>
              Page <strong>{page}</strong> of <strong>{Math.max(1, totalPages)}</strong> · {totalItems} total NDRs
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => onPageChange(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
