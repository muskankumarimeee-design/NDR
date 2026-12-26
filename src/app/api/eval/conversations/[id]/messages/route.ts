import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { processCustomerMessage } from "@/lib/ai/engine";

const EvalMessageSchema = z.object({
  text: z.string().min(1),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (process.env.ENABLE_EVAL_API !== "true") {
    return NextResponse.json(
      { error: "Evaluation API is disabled" },
      { status: 403 }
    );
  }

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = EvalMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await processCustomerMessage({
      conversationId: id,
      customerText: parsed.data.text,
    });

    return NextResponse.json({
      messages: result.messages,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to process evaluation message" },
      { status: 500 }
    );
  }
}
