import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const conversation = await prisma.conversation.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phoneMasked: true,
            preferredLanguage: true,
          },
        },
        shipment: {
          include: {
            timeline: { orderBy: { occurredAt: "asc" } },
            tmsOperations: { orderBy: { createdAt: "desc" } },
          },
        },
        ndr: true,
        messages: { orderBy: { createdAt: "asc" } },
        outcome: true,
      },
    });

    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    return NextResponse.json(conversation);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to load conversation" },
      { status: 500 }
    );
  }
}
