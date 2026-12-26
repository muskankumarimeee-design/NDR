import { z } from "zod";

export const LanguageEnum = z.enum(["EN", "HI", "HINGLISH", "TA"]);
export type LanguageCode = z.infer<typeof LanguageEnum>;

export const AgentActionEnum = z.enum([
  "ASK_CLARIFICATION",
  "SCHEDULE_REATTEMPT",
  "UPDATE_ADDRESS",
  "CONVERT_PREPAID",
  "INITIATE_RTO",
  "OPT_OUT",
  "ESCALATE_TO_OPS",
  "REDIRECT_OFF_TOPIC",
  "HANDLE_ABUSE",
]);
export type AgentAction = z.infer<typeof AgentActionEnum>;

export const AgentDecisionSchema = z.object({
  detected_language: LanguageEnum,
  action: AgentActionEnum,
  reattempt_date: z.string().nullable().optional().describe("YYYY-MM-DD in IST if scheduling reattempt"),
  reattempt_slot: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
  address: z
    .object({
      house_number: z.string().nullable().optional(),
      line1: z.string().nullable().optional(),
      landmark: z.string().nullable().optional(),
      city: z.string().nullable().optional(),
      pincode: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  rto_confirmed: z.boolean().optional().default(false),
  rto_reason: z.string().nullable().optional(),
  is_abusive: z.boolean().optional().default(false),
  is_off_topic: z.boolean().optional().default(false),
  reply_draft: z.string().describe("Natural response in detected_language; never confirm TMS success before execution"),
});

export type AgentDecision = z.infer<typeof AgentDecisionSchema>;
