import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { startNdrConversation } from "@/lib/ai/engine";

const StartSchema = z.object({
  awb: z.string().min(1),
  tms_api_key: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = StartSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid AWB" }, { status: 400 });
    }

    const res = await startNdrConversation({
      awb: parsed.data.awb,
      tmsApiKeyOverride: parsed.data.tms_api_key,
      isEval: false,
    });

    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to start conversation" },
      { status: 500 }
    );
  }
}
