# Dellivery AI — NDR Rescue Platform

AI-powered Non-Delivery Report (NDR) recovery platform for Dellivery, built with Next.js, TypeScript, Tailwind CSS, Prisma (PostgreSQL / Supabase), Claude API, Zod, and Recharts.

## Features

- **Resilient TMS Integration (`src/lib/tms/client.ts`)**:
  - Paginated `GET /v1/ndr` ingestion and `GET /v1/shipments/{awb}` lookup.
  - Keyed sliding-window rate limiter (max 30 requests/minute per key).
  - Exponential backoff with jitter for 5xx/network errors and `Retry-After` handling for HTTP 429.
  - Request timeouts via `AbortController`, `Idempotency-Key` on all writes, and mandatory shipment state/timeline verification before retrying uncertain writes.
  - Deduplication to prevent duplicate reattempts.
- **Stateful Multilingual AI Engine (`src/lib/ai/engine.ts`)**:
  - Supports **English**, **Hindi**, **Hinglish**, and **Tamil**.
  - Handles all 5 NDR reason codes (`CUSTOMER_NOT_REACHABLE`, `ADDRESS_ISSUE`, `FUTURE_DELIVERY_REQUESTED`, `CUSTOMER_REFUSED`, `COD_NOT_READY`).
  - Validates reattempt dates (today through +3 days IST, never Sundays) and slots (`morning`, `afternoon`, `evening`).
  - Validates pincodes via `GET /v1/pincodes/{pincode}` before updating TMS.
  - Enforces single-reminder cap, one-time refusal clarification before RTO, polite abuse handling, and off-topic redirection.
- **Safety & PII Layer (`src/lib/safety/`)**:
  - Masks phone numbers, emails, and stored addresses before external AI calls and logs.
  - Immediate `STOP` opt-out (`POST /v1/shipments/{awb}/opt-out`) and hard block on future automated messages.
  - Prevents false discount/refund promises and invented payment links.
- **Operations Dashboard (`src/components/dashboard/`)**:
  - 8 KPI cards, Recharts analytics (failure reasons, language distribution, brand performance, RTO savings).
  - Searchable, filterable NDR queue, WhatsApp-style conversation view with Human Takeover & manual reply, and full Shipment Timeline.
- **Evaluation API**:
  - `POST /api/eval/conversations`
  - `POST /api/eval/conversations/{id}/messages`
  - Gated by `ENABLE_EVAL_API="true"`.

## Setup

1. Copy `.env.example` to `.env` and fill in `DATABASE_URL`, `DIRECT_URL`, `TMS_API_KEY`, `ANTHROPIC_API_KEY`, and `ENABLE_EVAL_API`.
2. Push Prisma schema to Supabase PostgreSQL:
   ```bash
   npx prisma db push
   ```
3. Run unit tests:
   ```bash
   npx vitest run
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Run the 300-conversation evaluation:
   ```bash
   npx tsx scripts/run-eval.ts --dataset ./data/eval_300.json --baseUrl http://localhost:3000 --tmsKey YOUR_TMS_KEY
   ```

## Documentation

- Discovery Document: [`docs/discovery.md`](docs/discovery.md)
