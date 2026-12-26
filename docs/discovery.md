# Dellivery AI — NDR Rescue Platform: Discovery Document

## 1. Users and Stakeholders

| Role | Persona / Team | Primary Responsibilities & Needs |
| :--- | :--- | :--- |
| **End Customer** | D2C Shopper (India) | Receives COD/prepaid orders; interacts via WhatsApp-style messaging in English, Hindi, Hinglish, or Tamil to resolve failed deliveries without friction. |
| **Operations Specialist** | Dellivery NDR Ops Team | Monitors active NDR queues, handles escalated or abusive conversations, performs human takeover, and audits shipment timelines. |
| **D2C Brand Partner** | 2,000+ Merchant Brands | Tracks brand-level rescue rates, RTO savings, and customer experience metrics; configures brand-specific rules. |
| **Platform Engineering / AI Ops** | Dellivery Tech Team | Maintains TMS sandbox/production integrations, monitors rate limits, idempotency, PII compliance, and AI evaluation accuracy. |

## 2. Existing Workflow

1. Delivery partner attempts delivery and marks shipment as failed (NDR) in the Transport Management System (TMS) with a reason code (`CUSTOMER_NOT_REACHABLE`, `ADDRESS_ISSUE`, `FUTURE_DELIVERY_REQUESTED`, `CUSTOMER_REFUSED`, `COD_NOT_READY`).
2. Operations teams manually export NDR lists or trigger generic SMS/IVR blasts.
3. Customers rarely answer unknown calls or navigate rigid IVR menus.
4. Unresolved shipments sit in hubs for days before defaulting to Return-to-Origin (RTO), incurring two-way logistics costs and lost revenue.

## 3. Current Operational Problems

- **High First-Attempt Failure Rate:** ~18% of COD deliveries fail on the first attempt across 2,000 D2C brands.
- **Language & Script Barriers:** Generic English templates fail to engage customers who communicate in Hindi, Hinglish, or Tamil.
- **Manual Coordination Bottlenecks:** Ops teams manually verify pincodes, reschedule slots, and update TMS records, leading to slow resolution times and human error.
- **Duplicate or Lost Updates:** Flaky network/TMS APIs without idempotency cause duplicate reattempt schedules or missed RTO triggers.
- **Lack of Unified Visibility:** No single timeline linking customer conversation state, AI decisions, and TMS write-backs.

## 4. Business Objectives

- Automate first-contact NDR recovery over a familiar WhatsApp-style conversational interface in 4 languages (English, Hindi, Hinglish, Tamil).
- Accurately classify customer intent, collect required recovery details (date/slot, validated address, prepaid conversion, or RTO confirmation), and execute idempotent TMS write-backs.
- Reduce RTO rates and median resolution time while lowering cost per rescued shipment.
- Provide operations teams with real-time visibility, analytics, and seamless human takeover.

## 5. Success Metrics

| Metric | Target / Measurement |
| :--- | :--- |
| **Rescue Rate** | % of contacted NDRs successfully rescheduled or converted to prepaid vs. RTO. |
| **Median Resolution Time** | Time from NDR creation to confirmed TMS write-back. |
| **Estimated Cost Per Rescue** | AI + messaging + ops cost divided by total rescued shipments. |
| **Estimated RTO Savings** | Avoided reverse-logistics and lost-GMV cost from rescued shipments. |
| **AI Evaluation Accuracy** | Pass rate across the 300-conversation evaluation suite (action, date, slot, address, pincode rejection, STOP, abuse, off-topic, no false promises). |

## 6. Project Scope

**In Scope:**
- Paginated TMS NDR ingestion (`GET /v1/ndr`) and shipment inspection (`GET /v1/shipments/{awb}`).
- Resilient TMS client with 30 req/min rate limiting, exponential backoff, `Retry-After` on 429, 5xx retries, timeouts, write-verification before retry, and `Idempotency-Key` headers.
- Stateful Claude-powered conversation engine supporting English, Hindi, Hinglish, and Tamil across all 5 NDR reason codes.
- Business rule enforcement (today to +3 days IST, no Sundays, morning/afternoon/evening slots, pincode validation via `GET /v1/pincodes/{pincode}`, single reminder, no discount/refund promises).
- PII masking layer (phones/addresses masked before external AI calls; no raw PII in AI logs) and immediate `STOP` opt-out (`POST /v1/shipments/{awb}/opt-out`).
- Supabase PostgreSQL + Prisma ORM persistence with full shipment timelines.
- Enterprise Operations Dashboard (KPIs, NDR table, WhatsApp-style chat + human takeover, timeline, Recharts analytics).
- Evaluation API (`POST /api/eval/conversations`, `POST /api/eval/conversations/{id}/messages`) gated by env flag, plus 300-conversation evaluation runner.

## 7. Out-of-Scope Items

- Live WhatsApp Business API (Meta Cloud API) webhook provisioning and template approval (simulated via the WhatsApp-style web interface and eval API).
- Payment gateway checkout UI/settlement (delegated to TMS `POST /v1/shipments/{awb}/payment-mode`).
- Multi-tenant RBAC/SSO authentication for 2,000 external brand portals (focused on internal Dellivery Operations dashboard).
- Automated outbound voice/IVR calling.

## 8. Technical, Operational, and Privacy/Compliance Risks

### Technical Risks
- **TMS Sandbox Flakiness & Timeouts:** Simulated 5xx errors, 429 rate limits (30 req/min), and ambiguous timeouts. *Mitigation:* Token-bucket rate limiter, exponential backoff, `Idempotency-Key` on all writes, and mandatory `GET /v1/shipments/{awb}` state/timeline check before retrying uncertain writes.
- **LLM Hallucination / Rule Violations:** AI inventing payment links, promising discounts/refunds, or scheduling Sundays. *Mitigation:* Strict Zod-validated structured outputs, deterministic date/slot/pincode validation in application code before TMS calls, and never confirming before TMS success.

### Operational Risks
- **Customer Frustration / Abusive Replies:** Customers may be angry about failed deliveries or send irrelevant messages. *Mitigation:* Polite de-escalation, off-topic redirection, single-reminder cap, and one-click human takeover for ops.
- **Premature RTO or Wrong Address:** Updating TMS with unserviceable pincodes or triggering RTO without confirmation. *Mitigation:* Mandatory `GET /v1/pincodes/{pincode}` check and one-time clarification for `CUSTOMER_REFUSED`.

### Privacy and Compliance Risks
- **PII Leakage to External AI Providers:** Sending raw phone numbers or home addresses to Claude API / logs. *Mitigation:* Deterministic PII redaction/masking before LLM calls and sanitized structured logging.
- **Unsolicited Messaging (DND / Opt-out):** Continuing to message customers who say `STOP`. *Mitigation:* Immediate opt-out persistence in `OptOut` table, TMS `/opt-out` call, and hard pre-send guard blocking all future automated messages.
