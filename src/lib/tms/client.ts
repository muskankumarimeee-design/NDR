import { randomUUID } from "crypto";
import { globalTmsRateLimiter, KeyedRateLimiter } from "./rate-limiter";
import {
  PaymentModeRequest,
  ReattemptRequest,
  RtoRequest,
  TMSApiError,
  TMSNdrEvent,
  TMSNdrListResponse,
  TMSNdrListResponseSchema,
  TMSPincodeResponse,
  TMSPincodeResponseSchema,
  TMSShipment,
  TMSShipmentSchema,
  UpdateAddressRequest,
} from "./types";

export interface TMSClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  rateLimiter?: KeyedRateLimiter;
}

const DEFAULT_BASE_URL = "https://d2fx6o52qv8n2b.cloudfront.net";
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_RETRIES = 4;

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 2000;
  const seconds = Number(headerVal);
  if (!Number.isNaN(seconds) && seconds >= 0) {
    return Math.max(500, seconds * 1000);
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.max(500, dateMs - Date.now());
  }
  return 2000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffWithJitterMs(attempt: number, baseMs = 500): number {
  const exp = baseMs * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(exp + jitter, 15_000);
}

export class TMSClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly rateLimiter: KeyedRateLimiter;

  constructor(options: TMSClientOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.TMS_API_KEY ?? "";
    this.baseUrl = (options.baseUrl ?? process.env.TMS_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.rateLimiter = options.rateLimiter ?? globalTmsRateLimiter;
  }

  private assertApiKey(): void {
    if (!this.apiKey) {
      throw new TMSApiError({
        message: "TMS_API_KEY is not configured",
        status: 401,
        code: "MISSING_API_KEY",
        retryable: false,
      });
    }
  }

  private async requestOnce<T>(
    path: string,
    init: RequestInit & { idempotencyKey?: string } = {}
  ): Promise<{ status: number; data: T }> {
    this.assertApiKey();
    await this.rateLimiter.acquire(this.apiKey);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      ...(init.headers as Record<string, string> | undefined),
    };

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });

      const text = await response.text();
      let parsed: unknown = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { raw: text };
        }
      }

      if (!response.ok) {
        const errObj = (parsed as { error?: { code?: string; message?: string }; message?: string } | null) ?? {};
        const code = errObj.error?.code ?? `HTTP_${response.status}`;
        const message = errObj.error?.message ?? errObj.message ?? `TMS request failed with HTTP ${response.status}`;
        const retryAfterHeader = response.headers.get("Retry-After");
        const retryAfterSeconds =
          response.status === 429 ? Math.ceil(parseRetryAfterMs(retryAfterHeader) / 1000) : undefined;

        throw new TMSApiError({
          message,
          status: response.status,
          code,
          retryable: response.status === 429 || response.status >= 500,
          isTimeout: false,
          retryAfterSeconds,
          rawBody: parsed,
        });
      }

      return { status: response.status, data: parsed as T };
    } catch (err: unknown) {
      if (err instanceof TMSApiError) {
        throw err;
      }
      const isAbort = err instanceof Error && err.name === "AbortError";
      throw new TMSApiError({
        message: isAbort ? `TMS request timed out after ${this.timeoutMs}ms` : (err as Error)?.message ?? "Network error",
        status: isAbort ? 408 : 503,
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        retryable: true,
        isTimeout: isAbort,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Read request with 429 Retry-After + 5xx exponential backoff.
   */
  private async requestWithRetry<T>(path: string, init: RequestInit = {}): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const { data } = await this.requestOnce<T>(path, init);
        return data;
      } catch (err) {
        lastError = err;
        if (!(err instanceof TMSApiError) || !err.retryable || attempt === this.maxRetries) {
          throw err;
        }
        const waitMs =
          err.status === 429 && err.retryAfterSeconds
            ? err.retryAfterSeconds * 1000
            : backoffWithJitterMs(attempt);
        await sleep(waitMs);
      }
    }
    throw lastError;
  }

  /**
   * Write request with Idempotency-Key + mandatory shipment state/timeline verification
   * before retrying any uncertain write (timeout or 5xx).
   */
  private async writeWithVerification<T>(
    path: string,
    body: unknown,
    idempotencyKey: string,
    verifyAlreadyApplied: (shipment: TMSShipment) => boolean,
    awb: string
  ): Promise<{ data: T; verifiedAfterUncertainWrite: boolean; idempotencyKey: string }> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const { data } = await this.requestOnce<T>(path, {
          method: "POST",
          body: JSON.stringify(body),
          idempotencyKey,
        });
        return { data, verifiedAfterUncertainWrite: false, idempotencyKey };
      } catch (err) {
        lastError = err;
        if (!(err instanceof TMSApiError) || !err.retryable) {
          throw err;
        }

        // CRITICAL: A timeout or 5xx does not necessarily mean the write failed.
        // Check shipment state and existing timeline before retrying.
        if (err.isTimeout || err.status >= 500) {
          try {
            const shipment = await this.getShipment(awb);
            if (verifyAlreadyApplied(shipment)) {
              return {
                data: shipment as unknown as T,
                verifiedAfterUncertainWrite: true,
                idempotencyKey,
              };
            }
          } catch {
            // If verification read also fails transiently, fall through to backoff retry
          }
        }

        if (attempt === this.maxRetries) {
          throw err;
        }

        const waitMs =
          err.status === 429 && err.retryAfterSeconds
            ? err.retryAfterSeconds * 1000
            : backoffWithJitterMs(attempt);
        await sleep(waitMs);
      }
    }

    throw lastError;
  }

  async getNdrs(params: {
    status?: "open" | "closed";
    page?: number;
    perPage?: number;
    awb?: string;
  } = {}): Promise<{ items: TMSNdrEvent[]; nextPage: number | null; page: number }> {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.page) qs.set("page", String(params.page));
    if (params.perPage) qs.set("per_page", String(params.perPage));
    if (params.awb) qs.set("awb", params.awb);

    const raw = await this.requestWithRetry<unknown>(`/v1/ndr?${qs.toString()}`);
    const parsed: TMSNdrListResponse = TMSNdrListResponseSchema.parse(raw);
    const items = parsed.data ?? parsed.items ?? parsed.ndrs ?? [];
    return {
      items,
      nextPage: parsed.next_page ?? null,
      page: parsed.page ?? params.page ?? 1,
    };
  }

  async fetchAllNdrs(status: "open" | "closed" = "open", perPage = 50): Promise<TMSNdrEvent[]> {
    const all: TMSNdrEvent[] = [];
    let page: number | null = 1;
    let guard = 0;

    while (page !== null && guard < 100) {
      const res = await this.getNdrs({ status, page, perPage });
      all.push(...res.items);
      page = res.nextPage;
      guard++;
    }
    return all;
  }

  async getShipment(awb: string): Promise<TMSShipment> {
    const raw = await this.requestWithRetry<unknown>(`/v1/shipments/${encodeURIComponent(awb)}`);
    return TMSShipmentSchema.parse(raw);
  }

  async checkPincode(pincode: string): Promise<TMSPincodeResponse> {
    const raw = await this.requestWithRetry<unknown>(`/v1/pincodes/${encodeURIComponent(pincode)}`);
    return TMSPincodeResponseSchema.parse(raw);
  }

  async scheduleReattempt(
    awb: string,
    payload: ReattemptRequest,
    idempotencyKey = `reattempt-${awb}-${payload.date}-${payload.slot}`
  ) {
    // Never create duplicate reattempts: check existing shipment state/timeline first
    const current = await this.getShipment(awb);
    const hasExisting = hasMatchingReattempt(current, payload.date, payload.slot);
    if (hasExisting) {
      return {
        data: current,
        verifiedAfterUncertainWrite: true,
        idempotencyKey,
        deduplicated: true,
      };
    }

    const res = await this.writeWithVerification<unknown>(
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      payload,
      idempotencyKey,
      (shipment) => hasMatchingReattempt(shipment, payload.date, payload.slot),
      awb
    );
    return { ...res, deduplicated: false };
  }

  async updateAddress(
    awb: string,
    payload: UpdateAddressRequest,
    idempotencyKey = `address-${awb}-${payload.pincode}-${randomUUID().slice(0, 8)}`
  ) {
    return this.writeWithVerification<unknown>(
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      payload,
      idempotencyKey,
      (shipment) =>
        shipment.address?.pincode === payload.pincode &&
        (shipment.address?.line1 ?? "").toLowerCase() === payload.line1.toLowerCase(),
      awb
    );
  }

  async convertToPrepaid(
    awb: string,
    payload: PaymentModeRequest = { mode: "prepaid" },
    idempotencyKey = `prepaid-${awb}`
  ) {
    return this.writeWithVerification<{ payment_link?: string; status?: string }>(
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      payload,
      idempotencyKey,
      (shipment) => (shipment.payment_mode ?? "").toLowerCase() === "prepaid",
      awb
    );
  }

  async initiateRto(
    awb: string,
    payload: RtoRequest,
    idempotencyKey = `rto-${awb}`
  ) {
    return this.writeWithVerification<unknown>(
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      payload,
      idempotencyKey,
      (shipment) => shipment.status.toUpperCase().includes("RTO"),
      awb
    );
  }

  async optOut(awb: string, idempotencyKey = `optout-${awb}`) {
    return this.writeWithVerification<unknown>(
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      {},
      idempotencyKey,
      (shipment) =>
        shipment.opted_out === true ||
        shipment.status.toUpperCase().includes("OPT") ||
        (shipment.timeline ?? []).some((t) =>
          `${t.event ?? ""} ${t.detail ?? ""} ${t.type ?? ""} ${t.action ?? ""}`.toUpperCase().includes("OPT")
        ),
      awb
    );
  }

  async registerWebhook(url: string) {
    return this.requestWithRetry<unknown>("/v1/webhooks", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  }

  async createSandboxNdr(params: {
    reason_code: string;
    language?: string;
    customer_name?: string;
  }) {
    return this.requestWithRetry<unknown>("/v1/sandbox/ndr", {
      method: "POST",
      body: JSON.stringify(params),
    });
  }
}

export function hasMatchingReattempt(
  shipment: TMSShipment,
  date: string,
  slot: string
): boolean {
  if (
    shipment.reattempt_date === date &&
    (shipment.reattempt_slot ?? "").toLowerCase() === slot.toLowerCase()
  ) {
    return true;
  }
  if (
    shipment.next_attempt &&
    typeof shipment.next_attempt === "object" &&
    shipment.next_attempt.date === date &&
    (shipment.next_attempt.slot ?? "").toLowerCase() === slot.toLowerCase()
  ) {
    return true;
  }
  return (shipment.timeline ?? []).some((entry) => {
    const label = `${entry.event ?? ""} ${entry.detail ?? ""} ${entry.type ?? ""} ${entry.action ?? ""}`.toLowerCase();
    const matchesReattempt = label.includes("reattempt") || label.includes("re-attempt");
    const matchesDate = entry.date ? entry.date === date : label.includes(date.toLowerCase());
    const matchesSlot = entry.slot
      ? entry.slot.toLowerCase() === slot.toLowerCase()
      : label.includes(slot.toLowerCase());
    return matchesReattempt && matchesDate && matchesSlot;
  });
}
