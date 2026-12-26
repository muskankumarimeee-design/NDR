import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { startNdrConversation } from "@/lib/ai/engine";

const CreateEvalConversationSchema = z.object({
  awb: z.string().min(1),
  tms_api_key: z.string().min(1),
});

export async function POST(request: NextRequest) {
  if (process.env.ENABLE_EVAL_API !== "true") {
    return NextResponse.json(
      { error: "Evaluation API is disabled" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const parsed = CreateEvalConversationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await startNdrConversation({
      awb: parsed.data.awb,
      tmsApiKeyOverride: parsed.data.tms_api_key,
      isEval: true,
    });

    return NextResponse.json({
      conversation_id: result.conversationId,
      messages: result.messages,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to start evaluation conversation" },
      { status: 500 }
    );
  }
}
