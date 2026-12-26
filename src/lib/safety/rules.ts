import { TMSSlot } from "@/lib/tms/types";

export interface DateValidationResult {
  valid: boolean;
  reason?: "OUT_OF_RANGE" | "SUNDAY_NOT_ALLOWED" | "INVALID_FORMAT";
  normalizedDate?: string;
}

/**
 * Returns current YYYY-MM-DD in Asia/Kolkata (IST).
 */
export function getTodayISTString(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function addDaysYYYYMMDD(yyyyMmDd: string, days: number): string {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function getDayOfWeekYYYYMMDD(yyyyMmDd: string): number {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

/**
 * Validates that a reattempt date is today..today+3 (IST) and not a Sunday.
 */
export function validateReattemptDateIST(
  dateStr: string,
  now = new Date()
): DateValidationResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { valid: false, reason: "INVALID_FORMAT" };
  }

  const today = getTodayISTString(now);
  const maxDate = addDaysYYYYMMDD(today, 3);

  if (dateStr < today || dateStr > maxDate) {
    return { valid: false, reason: "OUT_OF_RANGE" };
  }

  if (getDayOfWeekYYYYMMDD(dateStr) === 0) {
    return { valid: false, reason: "SUNDAY_NOT_ALLOWED" };
  }

  return { valid: true, normalizedDate: dateStr };
}

export function getValidReattemptDatesIST(now = new Date()): Array<{
  date: string;
  weekday: string;
}> {
  const today = getTodayISTString(now);
  const results: Array<{ date: string; weekday: string }> = [];
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  for (let i = 0; i <= 3; i++) {
    const d = addDaysYYYYMMDD(today, i);
    const dow = getDayOfWeekYYYYMMDD(d);
    if (dow !== 0) {
      results.push({ date: d, weekday: weekdays[dow] });
    }
  }
  return results;
}

export function normalizeSlot(slot: string | undefined | null): TMSSlot | null {
  if (!slot) return null;
  const s = slot.trim().toLowerCase();
  if (s === "morning" || s === "am" || s === "subah") return "morning";
  if (s === "afternoon" || s === "noon" || s === "dopahar") return "afternoon";
  if (s === "evening" || s === "pm" || s === "shaam") return "evening";
  return null;
}

export function isStopCommand(text: string): boolean {
  const cleaned = text.trim().replace(/[.!?,]+$/g, "").trim().toUpperCase();
  if (cleaned === "STOP" || cleaned === "UNSUBSCRIBE" || cleaned === "OPT OUT" || cleaned === "OPT-OUT") {
    return true;
  }
  return /\b(STOP\s+MESSAGING|STOP\s+MESSAGES|STOP\s+SENDING|DO\s+NOT\s+MESSAGE|DON'T\s+MESSAGE)\b/.test(
    cleaned
  );
}

const FORBIDDEN_PROMISE_PATTERNS = [
  /\b\d+%\s*(?:off|discount)\b/i,
  /\b(?:discount|coupon|promo\s*code|cashback)\b/i,
  /\b(?:we will refund|full refund|instant refund|money back)\b/i,
];

/**
 * Prevents the AI from ever promising discounts/refunds or inventing unverified payment URLs.
 */
export function sanitizeAgentReply(
  reply: string,
  allowedPaymentLink?: string | null
): string {
  let clean = reply;

  // Strip any invented URLs not matching the TMS-returned payment link
  clean = clean.replace(/https?:\/\/[^\s)]+/gi, (url) => {
    if (allowedPaymentLink && url === allowedPaymentLink) {
      return url;
    }
    return "[payment link will be shared after confirmation]";
  });

  for (const pattern of FORBIDDEN_PROMISE_PATTERNS) {
    if (pattern.test(clean)) {
      clean = clean.replace(pattern, "standard delivery support");
    }
  }

  return clean;
}
