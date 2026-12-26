import { NextResponse } from "next/server";
import { ConversationStatus, NDRStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

const ESTIMATED_COST_PER_RESCUE_INR = 12.5;
const AVG_RTO_SAVINGS_PER_SHIPMENT_INR = 140;

export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "Database not configured: set DATABASE_URL in .env and run npx prisma db push." },
      { status: 503 }
    );
  }
  try {
    const [
      totalNdrs,
      customersContacted,
      conversationsActive,
      successfullyRescued,
      rtoConfirmed,
      resolvedNdrs,
      reasonGroups,
      languageGroups,
      brandGroups,
    ] = await Promise.all([
      prisma.nDR.count(),
      prisma.nDR.count({ where: { status: { not: NDRStatus.OPEN } } }),
      prisma.conversation.count({
        where: {
          status: {
            in: [
              ConversationStatus.ACTIVE,
              ConversationStatus.WAITING_CUSTOMER,
              ConversationStatus.REMINDER_SENT,
              ConversationStatus.HUMAN_TAKEOVER,
            ],
          },
        },
      }),
      prisma.nDR.count({ where: { status: NDRStatus.RESCUED } }),
      prisma.nDR.count({ where: { status: NDRStatus.RTO_CONFIRMED } }),
      prisma.nDR.findMany({
        where: { resolvedAt: { not: null } },
        select: { ndrCreatedAt: true, resolvedAt: true },
      }),
      prisma.nDR.groupBy({
        by: ["reasonCode"],
        _count: { _all: true },
      }),
      prisma.conversation.groupBy({
        by: ["language"],
        _count: { _all: true },
      }),
      prisma.shipment.findMany({
        select: {
          brandName: true,
          ndrs: { select: { status: true } },
        },
      }),
    ]);

    const resolutionMins = resolvedNdrs
      .map((r) =>
        r.resolvedAt
          ? Math.max(1, (r.resolvedAt.getTime() - r.ndrCreatedAt.getTime()) / 60000)
          : 0
      )
      .sort((a, b) => a - b);

    const medianResolutionMins =
      resolutionMins.length > 0
        ? Number(resolutionMins[Math.floor(resolutionMins.length / 2)].toFixed(1))
        : 0;

    const terminalTotal = successfullyRescued + rtoConfirmed;
    const rescueRate =
      terminalTotal > 0 ? Number(((successfullyRescued / terminalTotal) * 100).toFixed(1)) : 0;

    const estimatedRtoSavingsInr = successfullyRescued * AVG_RTO_SAVINGS_PER_SHIPMENT_INR;

    // Aggregate brand performance
    const brandMap = new Map<string, { brand: string; total: number; rescued: number; rto: number }>();
    for (const s of brandGroups) {
      const entry = brandMap.get(s.brandName) ?? { brand: s.brandName, total: 0, rescued: 0, rto: 0 };
      for (const n of s.ndrs) {
        entry.total++;
        if (n.status === NDRStatus.RESCUED) entry.rescued++;
        if (n.status === NDRStatus.RTO_CONFIRMED) entry.rto++;
      }
      brandMap.set(s.brandName, entry);
    }

    const brandPerformance = Array.from(brandMap.values())
      .map((b) => ({
        ...b,
        rescueRate: b.rescued + b.rto > 0 ? Number(((b.rescued / (b.rescued + b.rto)) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);

    return NextResponse.json({
      kpis: {
        totalNdrs,
        customersContacted,
        conversationsActive,
        successfullyRescued,
        rtoConfirmed,
        rescueRate,
        medianResolutionMins,
        estimatedCostPerRescue: successfullyRescued > 0 ? ESTIMATED_COST_PER_RESCUE_INR : 0,
        estimatedRtoSavingsInr,
      },
      charts: {
        failureReasons: reasonGroups.map((g) => ({
          reason: g.reasonCode,
          count: g._count._all,
        })),
        languageDistribution: languageGroups.map((g) => ({
          language: g.language,
          count: g._count._all,
        })),
        brandPerformance,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to load dashboard overview" },
      { status: 500 }
    );
  }
}
