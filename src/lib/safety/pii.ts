import { createHash } from "crypto";

const INDIAN_PHONE_REGEX = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const GENERIC_PHONE_REGEX = /\b\d{10,12}\b/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

export function hashPhone(phone: string): string {
  if (phone.startsWith("awb:")) {
    return createHash("sha256").update(`dellivery-pii:${phone}`).digest("hex");
  }
  const normalized = phone.replace(/\D/g, "").slice(-10);
  return createHash("sha256").update(`dellivery-pii:${normalized}`).digest("hex");
}

export function maskPhoneDisplay(phone: string): string {
  if (phone.startsWith("awb:")) return "Not shared";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `******${digits.slice(-4)}`;
}

export function maskAddressDisplay(address: string | null | undefined): string {
  if (!address) return "[NO_ADDRESS]";
  return "[ADDRESS_MASKED]";
}

/**
 * Masks phone numbers and emails before sending text to external AI logs or prompts.
 */
export function maskPIIForAI(text: string): string {
  return text
    .replace(INDIAN_PHONE_REGEX, "[PHONE_MASKED]")
    .replace(GENERIC_PHONE_REGEX, "[NUMBER_MASKED]")
    .replace(EMAIL_REGEX, "[EMAIL_MASKED]");
}

/**
 * Safe structured logger that never logs raw customer messages or raw PII.
 */
export function logSafeEvent(
  event: string,
  details: Record<string, string | number | boolean | null | undefined>
): void {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (typeof v === "string") {
      sanitized[k] = maskPIIForAI(v);
    } else {
      sanitized[k] = v;
    }
  }
  console.info(JSON.stringify({ ts: new Date().toISOString(), event, ...sanitized }));
}
