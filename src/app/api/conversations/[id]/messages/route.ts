import { NextRequest, NextResponse } from "next/server";
import { ConversationStatus, MessageSender, TimelineEventType } from "@prisma/client";
import { z } from "zod";
import { processCustomerMessage, sendSingleReminder } from "@/lib/ai/engine";
import { prisma } from "@/lib/db";
import { maskPIIForAI } from "@/lib/safety/pii";

const ActionSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("customer_reply"),
    text: z.string().min(1),
  }),
  z.object({
    mode: z.literal("operator_reply"),
    text: z.string().min(1),
    operatorName: z.string().optional(),
  }),
  z.object({
    mode: z.literal("toggle_takeover"),
    humanTakeover: z.boolean(),
    operatorName: z.string().optional(),
  }),
  z.object({
    mode: z.literal("send_reminder"),
  }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = ActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (data.mode === "customer_reply") {
      const result = await processCustomerMessage({
        conversationId: id,
        customerText: data.text,
      });
      return NextResponse.json(result);
    }

    if (data.mode === "send_reminder") {
      const result = await sendSingleReminder(id);
      return NextResponse.json(result);
    }

    if (data.mode === "toggle_takeover") {
      const conv = await prisma.conversation.update({
        where: { id },
        data: {
          humanTakeover: data.humanTakeover,
          assignedOperator: data.operatorName ?? "Ops Specialist",
          status: data.humanTakeover
            ? ConversationStatus.HUMAN_TAKEOVER
            : ConversationStatus.WAITING_CUSTOMER,
        },
      });
      if (conv.ndrId) {
        await prisma.nDR.update({
          where: { id: conv.ndrId },
          data: { assignedOperator: data.operatorName ?? "Ops Specialist" },
        });
      }
      await prisma.shipmentTimeline.create({
        data: {
          shipmentId: conv.shipmentId,
          awb: conv.awb,
          eventType: TimelineEventType.HUMAN_TAKEOVER,
          title: data.humanTakeover ? "Human Takeover Enabled" : "Returned to AI Agent",
          actor: "OPERATOR",
        },
      });
      return NextResponse.json({ humanTakeover: conv.humanTakeover });
    }

    // operator_reply
    const conv = await prisma.conversation.findUnique({ where: { id } });
    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }
    if (conv.status === ConversationStatus.OPTED_OUT) {
      return NextResponse.json(
        { error: "Cannot message customer who has opted out (STOP)" },
        { status: 403 }
      );
    }

    await prisma.$transaction([
      prisma.message.create({
        data: {
          conversationId: id,
          sender: MessageSender.OPERATOR,
          content: data.text,
          maskedContent: maskPIIForAI(data.text),
          language: conv.language,
        },
      }),
      prisma.conversation.update({
        where: { id },
        data: {
          humanTakeover: true,
          assignedOperator: data.operatorName ?? "Ops Specialist",
          status: ConversationStatus.HUMAN_TAKEOVER,
          lastAgentMsgAt: new Date(),
        },
      }),
      prisma.shipmentTimeline.create({
        data: {
          shipmentId: conv.shipmentId,
          awb: conv.awb,
          eventType: TimelineEventType.HUMAN_TAKEOVER,
          title: "Manual Operator Message Sent",
          actor: "OPERATOR",
        },
      }),
    ]);

    return NextResponse.json({ sent: true });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Operation failed" },
      { status: 500 }
    );
  }
}
