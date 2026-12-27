"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";

export interface BrandMetricRow {
  brand: string;
  total: number;
  open?: number;
  contacted?: number;
  rescued: number;
  rto: number;
  optedOut?: number;
  escalated?: number;
  rescueRate: number;
  rtoSavingsInr?: number;
}

export interface AnalyticsData {
  failureReasons: Array<{ reason: string; count: number }>;
  languageDistribution: Array<{ language: string; count: number }>;
  brandPerformance: BrandMetricRow[];
}

const COLORS = ["#0f172a", "#059669", "#0284c7", "#d97706", "#e11d48"];

export function AnalyticsCharts({
  charts,
  estimatedRtoSavingsInr,
  estimatedCostPerRescue,
  sourceFilter,
  onSourceFilterChange,
}: {
  charts: AnalyticsData;
  estimatedRtoSavingsInr: number;
  estimatedCostPerRescue: number;
  sourceFilter: string;
  onSourceFilterChange: (val: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>NDR Failure Reasons Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="h-72">
          {charts.failureReasons.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              No NDR reason data yet. Sync NDRs from TMS to view analytics.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={charts.failureReasons.map((d) => ({
                  ...d,
                  label: d.reason.replace(/_/g, " "),
                }))}
                layout="vertical"
                margin={{ left: 20, right: 20, top: 8, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 12 }} />
                <YAxis
                  dataKey="label"
                  type="category"
                  width={150}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip />
                <Bar dataKey="count" fill="#0f172a" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Customer Language Distribution</CardTitle>
        </CardHeader>
        <CardContent className="h-72">
          {charts.languageDistribution.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              No conversation language data yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.languageDistribution}
                  dataKey="count"
                  nameKey="language"
                  cx="50%"
                  cy="50%"
                  outerRadius={90}
                  label={({ name, value }) => `${name}: ${value}`}
                >
                  {charts.languageDistribution.map((_, idx) => (
                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Brand Performance &amp; Financial Impact</CardTitle>
            <p className="mt-0.5 text-xs text-slate-500">
              Showing all {charts.brandPerformance.length} brands (Total NDRs, Rescued, RTO, and Est. Savings)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <select
              value={sourceFilter}
              onChange={(e) => onSourceFilterChange(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
            >
              <option value="ALL">All NDRs</option>
              <option value="PILOT">Synced Brands Only</option>
              <option value="EVAL">Eval Runs Only</option>
            </select>
            <span>
              Est. RTO Savings:{" "}
              <strong className="text-emerald-700">
                ₹{estimatedRtoSavingsInr.toLocaleString("en-IN")}
              </strong>
            </span>
            <span>
              Cost / Rescue:{" "}
              <strong className="text-slate-900">
                ₹{estimatedCostPerRescue.toFixed(2)}
              </strong>
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="h-80">
            {charts.brandPerformance.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                No brand performance data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={charts.brandPerformance}
                  margin={{ top: 8, right: 16, left: 0, bottom: 28 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="brand"
                    tick={{ fontSize: 11 }}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                    height={55}
                  />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="total" name="Total NDRs" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="rescued" name="Rescued" fill="#059669" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="rto" name="RTO Confirmed" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {charts.brandPerformance.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Brand</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total NDRs</th>
                    <th className="px-4 py-2.5 text-right font-medium">Contacted</th>
                    <th className="px-4 py-2.5 text-right font-medium">Rescued</th>
                    <th className="px-4 py-2.5 text-right font-medium">RTO</th>
                    <th className="px-4 py-2.5 text-right font-medium">Rescue Rate</th>
                    <th className="px-4 py-2.5 text-right font-medium">Est. RTO Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {charts.brandPerformance.map((row) => (
                    <tr key={row.brand} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-medium text-slate-900">{row.brand}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-700">{row.total}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-700">{row.contacted ?? 0}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-medium text-emerald-700">{row.rescued}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-medium text-rose-700">{row.rto}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-slate-900">{row.rescueRate}%</td>
                      <td className="px-4 py-2 text-right tabular-nums font-medium text-emerald-700">
                        ₹{(row.rtoSavingsInr ?? row.rescued * 140).toLocaleString("en-IN")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
