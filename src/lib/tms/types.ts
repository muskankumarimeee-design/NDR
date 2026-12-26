import { z } from "zod";

export const TMSReasonCodeSchema = z.enum([
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
]);
export type TMSReasonCode = z.infer<typeof TMSReasonCodeSchema>;

export const TMSSlotSchema = z.enum(["morning", "afternoon", "evening"]);
export type TMSSlot = z.infer<typeof TMSSlotSchema>;

export const TMSNdrEventSchema = z
  .object({
    id: z.string().optional(),
    ndr_id: z.string().optional(),
    awb: z.string(),
    status: z.string().optional(),
    reason_code: z.string(),
    reason: z.string().optional(),
    courier_remark: z.string().optional(),
    language: z.string().optional(),
    customer_name: z.string().optional(),
    customer_phone: z.string().optional(),
    customer: z
      .object({
        name: z.string().optional(),
        phone: z.string().optional(),
        preferred_language: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
    address: z
      .object({
        line1: z.string().optional(),
        landmark: z.string().optional(),
        city: z.string().optional(),
        pincode: z.string().optional(),
      })
      .passthrough()
      .optional(),
    brand_name: z.string().optional(),
    brand: z.string().optional(),
    order_id: z.string().optional(),
    payment_mode: z.string().optional(),
    cod_amount: z.number().optional(),
    attempt_number: z.number().optional(),
    attempt_no: z.number().optional(),
    attempted_at: z.string().optional(),
    created_at: z.string().optional(),
  })
  .passthrough();
export type TMSNdrEvent = z.infer<typeof TMSNdrEventSchema>;

export const TMSNdrListResponseSchema = z
  .object({
    data: z.array(TMSNdrEventSchema).optional(),
    items: z.array(TMSNdrEventSchema).optional(),
    ndrs: z.array(TMSNdrEventSchema).optional(),
    page: z.number().optional(),
    per_page: z.number().optional(),
    next_page: z.number().nullable().optional(),
    total: z.number().optional(),
  })
  .passthrough();
export type TMSNdrListResponse = z.infer<typeof TMSNdrListResponseSchema>;

export const TMSTimelineEntrySchema = z
  .object({
    id: z.string().optional(),
    at: z.string().optional(),
    event: z.string().optional(),
    detail: z.string().optional(),
    type: z.string().optional(),
    action: z.string().optional(),
    status: z.string().optional(),
    note: z.string().optional(),
    reason: z.string().optional(),
    date: z.string().optional(),
    slot: z.string().optional(),
    timestamp: z.string().optional(),
    created_at: z.string().optional(),
  })
  .passthrough();
export type TMSTimelineEntry = z.infer<typeof TMSTimelineEntrySchema>;

export const TMSShipmentSchema = z
  .object({
    awb: z.string(),
    status: z.string(),
    order_id: z.string().optional(),
    brand: z.string().optional(),
    brand_name: z.string().optional(),
    payment_mode: z.string().optional(),
    cod_amount: z.number().optional(),
    payment_link: z.string().optional(),
    customer_name: z.string().optional(),
    customer_phone: z.string().optional(),
    language: z.string().optional(),
    reason_code: z.string().optional(),
    reattempt_date: z.string().optional(),
    reattempt_slot: z.string().optional(),
    next_attempt: z
      .union([
        z.object({
          date: z.string().optional(),
          slot: z.string().optional(),
        }).passthrough(),
        z.string(),
        z.null(),
      ])
      .optional(),
    opted_out: z.boolean().optional(),
    address: z
      .object({
        line1: z.string().optional(),
        landmark: z.string().optional(),
        city: z.string().optional(),
        state: z.string().optional(),
        pincode: z.string().optional(),
      })
      .passthrough()
      .optional(),
    timeline: z.array(TMSTimelineEntrySchema).optional(),
  })
  .passthrough();
export type TMSShipment = z.infer<typeof TMSShipmentSchema>;

export const TMSPincodeResponseSchema = z
  .object({
    pincode: z.string().optional(),
    valid: z.boolean().optional(),
    serviceable: z.boolean(),
    city: z.string().optional(),
    state: z.string().optional(),
    cod_available: z.boolean().optional(),
    prepaid_available: z.boolean().optional(),
    message: z.string().optional(),
  })
  .passthrough();
export type TMSPincodeResponse = z.infer<typeof TMSPincodeResponseSchema>;

export interface ReattemptRequest {
  date: string; // YYYY-MM-DD (IST)
  slot: TMSSlot;
  note?: string;
}

export interface UpdateAddressRequest {
  line1: string;
  landmark?: string;
  city: string;
  pincode: string;
}

export interface PaymentModeRequest {
  mode: "prepaid";
}

export interface RtoRequest {
  reason: string;
}

export class TMSApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly isTimeout: boolean;
  public readonly retryAfterSeconds?: number;
  public readonly rawBody?: unknown;

  constructor(params: {
    message: string;
    status: number;
    code?: string;
    retryable?: boolean;
    isTimeout?: boolean;
    retryAfterSeconds?: number;
    rawBody?: unknown;
  }) {
    super(params.message);
    this.name = "TMSApiError";
    this.status = params.status;
    this.code = params.code ?? "TMS_ERROR";
    this.retryable = params.retryable ?? false;
    this.isTimeout = params.isTimeout ?? false;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.rawBody = params.rawBody;
  }
}
