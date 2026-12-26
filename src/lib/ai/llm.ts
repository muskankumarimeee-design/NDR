import Anthropic from "@anthropic-ai/sdk";

export interface LLMMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LLMGenerateResult {
  provider: "gemini" | "anthropic";
  model: string;
  rawText: string;
}

/**
 * Pluggable structured JSON LLM caller.
 * Prefers Anthropic Claude when ANTHROPIC_API_KEY is configured,
 * otherwise uses Google Gemini (free tier, gemini-3.5-flash-lite).
 */
export async function generateDecisionJSON(params: {
  systemPrompt: string;
  messages: LLMMessage[];
}): Promise<LLMGenerateResult> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const preferred = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();

  const useGemini =
    preferred === "gemini" || (Boolean(geminiKey) && preferred !== "anthropic" && !anthropicKey);

  if (useGemini) {
    if (!geminiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const contents = params.messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    let res: Response | null = null;
    let data: {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    } | null = null;

    for (let attempt = 0; attempt < 4; attempt++) {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: params.systemPrompt }],
          },
          contents,
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0,
            maxOutputTokens: 800,
          },
        }),
      });

      data = await res.json().catch(() => null);
      if (res.ok) break;

      const retryable = res.status === 429 || res.status === 500 || res.status === 503 || res.status === 504;
      if (!retryable || attempt === 3) {
        const msg = data?.error?.message ?? `Gemini API failed with HTTP ${res.status}`;
        throw new Error(msg);
      }

      const waitMs = 1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
      await new Promise((r) => setTimeout(r, waitMs));
    }

    const parts: Array<{ text?: string }> = data?.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts.map((p) => p.text ?? "").join("").trim();
    if (!rawText) {
      throw new Error("Gemini returned an empty response");
    }

    return { provider: "gemini", model, rawText };
  }

  if (!anthropicKey) {
    throw new Error("No LLM API key configured. Set GEMINI_API_KEY or ANTHROPIC_API_KEY in .env");
  }

  const anthropic = new Anthropic({ apiKey: anthropicKey });
  const model = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-4-20250514";

  const response = await anthropic.messages.create({
    model,
    max_tokens: 700,
    system: params.systemPrompt,
    messages: params.messages,
  });

  const rawText = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

  return { provider: "anthropic", model, rawText };
}
