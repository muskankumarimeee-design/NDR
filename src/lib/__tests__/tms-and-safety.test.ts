import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { maskPhoneDisplay, maskPIIForAI } from "../safety/pii";
import {
  addDaysYYYYMMDD,
  getDayOfWeekYYYYMMDD,
  getTodayISTString,
  isStopCommand,
  normalizeSlot,
  sanitizeAgentReply,
  validateReattemptDateIST,
} from "../safety/rules";
import { hasMatchingReattempt, TMSClient } from "../tms/client";
import { KeyedRateLimiter } from "../tms/rate-limiter";
import { TMSNdrEventSchema } from "../tms/types";

describe("Safety & PII Layer", () => {
  it("masks Indian phone numbers and emails before external AI calls", () => {
    const raw = "Call me on +91 9876543210 or email ujjwal@example.com";
    const masked = maskPIIForAI(raw);
    expect(masked).not.toContain("9876543210");
    expect(masked).not.toContain("ujjwal@example.com");
    expect(masked).toContain("[PHONE_MASKED]");
    expect(masked).toContain("[EMAIL_MASKED]");
  });

  it("masks display phone numbers to last 4 digits", () => {
    expect(maskPhoneDisplay("+919876543210")).toBe("******3210");
  });

  it("detects STOP commands accurately without false-positiving on abuse", () => {
    expect(isStopCommand("STOP")).toBe(true);
    expect(isStopCommand("  stop ")).toBe(true);
    expect(isStopCommand("stop!")).toBe(true);
    expect(isStopCommand("Please stop messaging me")).toBe(true);
    expect(isStopCommand("You people are useless idiots, stop wasting my time")).toBe(false);
    expect(isStopCommand("Deliver tomorrow morning")).toBe(false);
  });

  it("enforces IST today..+3 days and blocks Sundays", () => {
    // Fixed Sunday in 2026: 2026-12-27 is a Sunday
    const saturday = new Date("2026-12-26T10:00:00+05:30");
    const today = getTodayISTString(saturday);
    expect(today).toBe("2026-12-26");

    // Today (Saturday) is valid
    expect(validateReattemptDateIST("2026-12-26", saturday).valid).toBe(true);

    // Sunday (2026-12-27) is blocked
    const sundayRes = validateReattemptDateIST("2026-12-27", saturday);
    expect(sundayRes.valid).toBe(false);
    expect(sundayRes.reason).toBe("SUNDAY_NOT_ALLOWED");

    // +3 days (Tuesday 2026-12-29) is valid
    expect(validateReattemptDateIST("2026-12-29", saturday).valid).toBe(true);

    // +4 days (2026-12-30) is out of range
    const outRes = validateReattemptDateIST("2026-12-30", saturday);
    expect(outRes.valid).toBe(false);
    expect(outRes.reason).toBe("OUT_OF_RANGE");

    // Verify helper
    expect(getDayOfWeekYYYYMMDD("2026-12-27")).toBe(0);
    expect(addDaysYYYYMMDD("2026-12-26", 1)).toBe("2026-12-27");
  });

  it("normalizes delivery slots", () => {
    expect(normalizeSlot("Morning")).toBe("morning");
    expect(normalizeSlot("AFTERNOON")).toBe("afternoon");
    expect(normalizeSlot("shaam")).toBe("evening");
    expect(normalizeSlot("midnight")).toBeNull();
  });

  it("strips false discount/refund promises and invented URLs", () => {
    const dirty =
      "We will give you 20% off and a full refund! Pay here: https://fake.link/pay";
    const clean = sanitizeAgentReply(dirty, "https://tms.dellivery.in/pay/123");
    expect(clean).not.toContain("20% off");
    expect(clean).not.toContain("full refund");
    expect(clean).not.toContain("https://fake.link/pay");

    const validPayment = "Pay here: https://tms.dellivery.in/pay/123";
    expect(
      sanitizeAgentReply(validPayment, "https://tms.dellivery.in/pay/123")
    ).toContain("https://tms.dellivery.in/pay/123");
  });
});

describe("TMS Client Resilience & Idempotency", () => {
  it("detects existing matching reattempt to prevent duplicates", () => {
    const shipment = {
      awb: "AWB123",
      status: "REATTEMPT_SCHEDULED",
      reattempt_date: "2026-12-28",
      reattempt_slot: "morning",
    };
    expect(hasMatchingReattempt(shipment, "2026-12-28", "morning")).toBe(true);
    expect(hasMatchingReattempt(shipment, "2026-12-28", "evening")).toBe(false);
  });

  it("verifies shipment state after an uncertain timeout before retrying write", async () => {
    const originalFetch = global.fetch;
    let callCount = 0;

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      callCount++;
      const url = String(input);
      // 1. Initial getShipment check before scheduleReattempt
      if (callCount === 1 && url.includes("/v1/shipments/AWB999") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({ awb: "AWB999", status: "NDR", timeline: [] }),
          { status: 200 }
        );
      }
      // 2. POST reattempt simulates timeout/AbortError
      if (url.includes("/reattempt")) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      // 3. Verification GET /v1/shipments/AWB999 shows write actually succeeded!
      return new Response(
        JSON.stringify({
          awb: "AWB999",
          status: "REATTEMPT_SCHEDULED",
          reattempt_date: "2026-12-28",
          reattempt_slot: "afternoon",
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    try {
      const client = new TMSClient({
        apiKey: "test-key",
        timeoutMs: 200,
        maxRetries: 2,
        rateLimiter: new KeyedRateLimiter(100, 60_000),
      });
      const res = await client.scheduleReattempt("AWB999", {
        date: "2026-12-28",
        slot: "afternoon",
      });
      expect(res.verifiedAfterUncertainWrite).toBe(true);
      expect(callCount).toBe(3); // Initial GET + POST timeout + Verification GET (no duplicate POST!)
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("parses all 2,000 real NDR events from ndr_events.jsonl", () => {
    const filePath = path.resolve(process.cwd(), "data/dellivery_pack/ndr_events.jsonl");
    const lines = fs.readFileSync(filePath, "utf-8").trim().split("\n");
    expect(lines.length).toBe(2000);
    for (const line of lines) {
      const parsed = TMSNdrEventSchema.parse(JSON.parse(line));
      expect(parsed.awb).toBeTruthy();
      expect(parsed.customer?.phone).toBeTruthy();
    }
  });
});
