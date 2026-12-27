"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Clock,
  MessageSquare,
  Package,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { AnalyticsCharts, AnalyticsData } from "./AnalyticsCharts";
import { KpiData, KpiGrid } from "./KpiGrid";
import { NdrItem, NdrTable } from "./NdrTable";
import { TimelinePanel } from "./TimelinePanel";
import { ConversationDetail, WhatsAppChatPanel } from "./WhatsAppChatPanel";

type TabId = "overview" | "ndr" | "chat" | "timeline";

const EMPTY_KPIS: KpiData = {
  totalNdrs: 0,
  customersContacted: 0,
  conversationsActive: 0,
  successfullyRescued: 0,
  rtoConfirmed: 0,
  rescueRate: 0,
  medianResolutionMins: 0,
  estimatedCostPerRescue: 0,
  estimatedRtoSavingsInr: 0,
};

const EMPTY_CHARTS: AnalyticsData = {
  failureReasons: [],
  languageDistribution: [],
  brandPerformance: [],
};

export function OperationsDashboard() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [kpis, setKpis] = useState<KpiData>(EMPTY_KPIS);
  const [charts, setCharts] = useState<AnalyticsData>(EMPTY_CHARTS);
  const [ndrs, setNdrs] = useState<NdrItem[]>([]);
  const [loadingNdrs, setLoadingNdrs] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [reasonFilter, setReasonFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("PILOT");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [conversationDetail, setConversationDetail] = useState<ConversationDetail | null>(null);
  const [selectedTimelineItem, setSelectedTimelineItem] = useState<NdrItem | null>(null);

  const [overviewSource, setOverviewSource] = useState("ALL");

  const loadOverview = useCallback(async () => {
    try {
      const qs = overviewSource !== "ALL" ? `?source=${overviewSource}` : "";
      const res = await fetch(`/api/dashboard/overview${qs}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.kpis) setKpis(data.kpis);
      if (data.charts) setCharts(data.charts);
    } catch {
      // handled gracefully
    }
  }, [overviewSource]);

  const loadNdrs = useCallback(async () => {
    setLoadingNdrs(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set("search", search);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (reasonFilter !== "ALL") qs.set("reason", reasonFilter);
      if (sourceFilter !== "ALL") qs.set("source", sourceFilter);
      qs.set("page", String(page));
      const res = await fetch(`/api/ndr?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load NDRs");
      setNdrs(data.items ?? []);
      setTotalPages(data.totalPages ?? 1);
      setTotalItems(data.total ?? 0);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingNdrs(false);
    }
  }, [search, statusFilter, reasonFilter, sourceFilter, page]);

  const loadConversation = useCallback(async (id: string) => {
    const res = await fetch(`/api/conversations/${id}`);
    if (res.ok) {
      const data = await res.json();
      setConversationDetail(data);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    loadNdrs();
  }, [loadOverview, loadNdrs]);

  useEffect(() => {
    if (selectedConversationId) {
      loadConversation(selectedConversationId);
    }
  }, [selectedConversationId, loadConversation]);

  async function handleSyncTms() {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch("/api/ndr/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "TMS sync failed");
      await Promise.all([loadOverview(), loadNdrs()]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  async function handleStartConversation(awb: string) {
    setError(null);
    try {
      const res = await fetch("/api/conversations/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ awb }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to start conversation");
      setSelectedConversationId(data.conversationId);
      setActiveTab("chat");
      await Promise.all([loadOverview(), loadNdrs()]);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const tabs: Array<{ id: TabId; label: string; icon: typeof BarChart3 }> = [
    { id: "overview", label: "Overview & Analytics", icon: BarChart3 },
    { id: "ndr", label: "NDR Queue", icon: Package },
    { id: "chat", label: "WhatsApp Rescue", icon: MessageSquare },
    { id: "timeline", label: "Shipment Timeline", icon: Clock },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white font-bold text-sm">
              D
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-slate-900">
                  Dellivery AI — NDR Rescue
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200">
                  <ShieldCheck className="h-3 w-3" /> PII Guard Active
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Autonomous COD &amp; NDR Recovery Operations Console
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                loadOverview();
                loadNdrs();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={syncing}
              onClick={handleSyncTms}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing TMS..." : "Sync TMS NDRs"}
            </Button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 px-4 sm:px-6 border-t border-slate-100">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 break-words overflow-hidden">
            {error}
          </div>
        )}

        {activeTab === "overview" && (
          <>
            <KpiGrid kpis={kpis} />
            <AnalyticsCharts
              charts={charts}
              estimatedRtoSavingsInr={kpis.estimatedRtoSavingsInr}
              estimatedCostPerRescue={kpis.estimatedCostPerRescue}
              sourceFilter={overviewSource}
              onSourceFilterChange={setOverviewSource}
            />
          </>
        )}

        {activeTab === "ndr" && (
          <NdrTable
            items={ndrs}
            loading={loadingNdrs}
            search={search}
            onSearchChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            statusFilter={statusFilter}
            onStatusFilterChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
            reasonFilter={reasonFilter}
            onReasonFilterChange={(v) => {
              setReasonFilter(v);
              setPage(1);
            }}
            sourceFilter={sourceFilter}
            onSourceFilterChange={(v) => {
              setSourceFilter(v);
              setPage(1);
            }}
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            onPageChange={setPage}
            onStartConversation={handleStartConversation}
            onSelectConversation={(id) => {
              setSelectedConversationId(id);
              setActiveTab("chat");
            }}
            onSelectTimeline={(item) => {
              setSelectedTimelineItem(item);
              setActiveTab("timeline");
            }}
          />
        )}

        {activeTab === "chat" && (
          <WhatsAppChatPanel
            conversation={conversationDetail}
            onRefresh={async () => {
              if (selectedConversationId) {
                await Promise.all([
                  loadConversation(selectedConversationId),
                  loadOverview(),
                  loadNdrs(),
                ]);
              }
            }}
          />
        )}

        {activeTab === "timeline" && (
          <TimelinePanel item={selectedTimelineItem} />
        )}
      </main>
    </div>
  );
}
