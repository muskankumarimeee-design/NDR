import { NextRequest, NextResponse } from "next/server";
import { NDRReasonCode, NDRStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

export async function GET(request: NextRequest) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "Database not configured: set DATABASE_URL in .env and run npx prisma db push." },
      { status: 503 }
    );
  }
  try {
    const { searchParams } = request.nextUrl;
    const search = searchParams.get("search")?.trim() ?? "";
    const status = searchParams.get("status")?.trim() ?? "";
    const reason = searchParams.get("reason")?.trim() ?? "";
    const source = searchParams.get("source")?.trim() ?? "ALL"; // ALL | PILOT | EVAL
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(searchParams.get("perPage") ?? 25)));

    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") {
      where.status = status as NDRStatus;
    }
    if (reason && reason !== "ALL") {
      where.reasonCode = reason as NDRReasonCode;
    }
    if (source === "PILOT") {
      where.NOT = { awb: { startsWith: "DLVS" } };
    } else if (source === "EVAL") {
      where.awb = { startsWith: "DLVS" };
    }
    if (search) {
      where.OR = [
        { awb: { contains: search, mode: "insensitive" } },
        { shipment: { brandName: { contains: search, mode: "insensitive" } } },
        { shipment: { customer: { name: { contains: search, mode: "insensitive" } } } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.nDR.count({ where }),
      prisma.nDR.findMany({
        where,
        orderBy: { ndrCreatedAt: "desc" },
        skip: (page - 1) * perPage,
        take: perPage,
        include: {
          shipment: {
            include: {
              customer: {
                select: {
                  id: true,
                  name: true,
                  phoneMasked: true,
                  preferredLanguage: true,
                },
              },
              timeline: {
                orderBy: { occurredAt: "asc" },
              },
            },
          },
          conversations: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              outcome: true,
            },
          },
        },
      }),
    ]);

    return NextResponse.json({
      items,
      total,
      page,
      perPage,
      totalPages: Math.ceil(total / perPage),
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to fetch NDRs" },
      { status: 500 }
    );
  }
}
