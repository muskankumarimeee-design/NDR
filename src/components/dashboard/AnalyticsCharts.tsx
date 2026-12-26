"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";

export interface AnalyticsData {
  failureReasons: Array<{ reason: string; count: number }>;
  languageDistribution: Array<{ language: string; count: number }>;
  brandPerformance: Array<{
    brand: string;
    total: number;
    rescued: number;
    rto: number;
    rescueRate: number;
  }>;
}

const COLORS = ["#0f172a", "#059669", "#0284c7", "#d97706", "#e11d48"];

export function AnalyticsCharts({
  charts,
  estimatedRtoSavingsInr,
  estimatedCostPerRescue,
}: {
  charts: AnalyticsData;
  estimatedRtoSavingsInr: number;
  estimatedCostPerRescue: number;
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
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Brand Performance & Financial Impact</CardTitle>
          <div className="flex gap-4 text-xs text-slate-600">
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
        <CardContent className="h-72">
          {charts.brandPerformance.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              No brand performance data yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.brandPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="brand" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="rescued" name="Rescued" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="rto" name="RTO Confirmed" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
