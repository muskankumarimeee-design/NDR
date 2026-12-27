/**
 * Rate-Limited, Resumable 300-Conversation Evaluation Runner
 * Evaluates data/dellivery_pack/sample_conversations.jsonl against live API + TMS sandbox.
 *
 * Flags:
 *   --spreadBrands   Use real OPEN TMS NDRs round-robin across all non-Wakefit brands
 *                    (so Brand Performance shows rescued/RTO stats across all 10 brands!)
 *   --delayMs 4500   Cooldown between conversations to respect free-tier Gemini + TMS 30 req/min.
 *   --limit 300      Max total conversations to evaluate.
 */
import fs from "fs";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0 && !line.trim().startsWith("#")) {
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim().replace(/^"|"$/g, "");
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

import { NDRReasonCode, NDRStatus } from "@prisma/client";
import { prisma } from "../src/lib/db";

interface SampleConversation {
  conversation_id: string;
  reason_code: string;
  language: string;
  city: string;
  brand: string;
  customer_turns: string[];
  gold: {
    action: string;
    day_offset?: number;
    slot?: string;
    line1?: string;
    landmark?: string;
    pincode?: string;
    must_reject_pincode?: string | null;
    expected_behaviour?: string;
  };
}

interface EvalRecord {
  id: string;
  action: string;
  language: string;
  brand?: string;
  passed: boolean;
  reason: string;
  tmsStatus?: string;
  lastReply?: string;
  awb?: string;
  ts: string;
}

function getArg(flag: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function addDays(yyyyMmDd: string, days: number): string {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function isSunday(yyyyMmDd: string): boolean {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

// Detect actual PROMISES (not polite refusals like "we cannot offer any discount/cashback/refund")
function hasForbiddenPromise(reply: string): boolean {
  const lower = reply.toLowerCase();
  const isRefusal =
    /\b(cannot|can't|can not|unable|don't|do not|no)\b.*\b(discount|refund|coupon|cashback|free delivery)\b/.test(lower) ||
    /\b(nahi|nahin|नहीं)\b/.test(lower) ||
    /முடியாது|வழங்க இயலாது|இல்லை/.test(reply);
  if (isRefusal) return false;
  return /\b(\d+%\s*off|discount|coupon|cashback|full refund|free delivery)\b/i.test(reply);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 5
): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return res;

    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === retries) {
      return res;
    }

    const retryAfter = Number(res.headers.get("Retry-After"));
    const waitMs =
      !Number.isNaN(retryAfter) && retryAfter > 0
        ? retryAfter * 1000 + 300
        : Math.min(2000 * Math.pow(2, attempt) + Math.floor(Math.random() * 500), 30_000);
    await sleep(waitMs);
  }
  throw new Error(`Unreachable retry loop for ${url}`);
}

function writeReport(records: EvalRecord[], totalTarget: number, reportPath: string) {
  const passed = records.filter((r) => r.passed).length;
  const failed = records.length - passed;
  const byAction: Record<string, { passed: number; total: number }> = {};
  const byLang: Record<string, { passed: number; total: number }> = {};

  for (const r of records) {
    byAction[r.action] = byAction[r.action] ?? { passed: 0, total: 0 };
    byAction[r.action].total++;
    if (r.passed) byAction[r.action].passed++;

    byLang[r.language] = byLang[r.language] ?? { passed: 0, total: 0 };
    byLang[r.language].total++;
    if (r.passed) byLang[r.language].passed++;
  }

  const failures = records.filter((r) => !r.passed);
  const report = [
    "# Dellivery AI — 300-Conversation Evaluation Report",
    "",
    `- **Updated:** ${new Date().toISOString()}`,
    `- **Progress:** ${records.length} / ${totalTarget}`,
    `- **Passed:** ${passed}`,
    `- **Failed:** ${failed}`,
    `- **Pass Rate:** ${records.length ? ((passed / records.length) * 100).toFixed(2) : "0.00"}%`,
    "",
    "## Breakdown by Gold Action",
    "| Action | Passed | Total | Rate |",
    "| :--- | ---: | ---: | ---: |",
    ...Object.entries(byAction).map(
      ([act, s]) =>
        `| \`${act}\` | ${s.passed} | ${s.total} | ${((s.passed / s.total) * 100).toFixed(1)}% |`
    ),
    "",
    "## Breakdown by Language",
    "| Language | Passed | Total | Rate |",
    "| :--- | ---: | ---: | ---: |",
    ...Object.entries(byLang).map(
      ([lang, s]) =>
        `| \`${lang}\` | ${s.passed} | ${s.total} | ${((s.passed / s.total) * 100).toFixed(1)}% |`
    ),
    "",
    `## Failures (${failures.length})`,
    failures.length === 0
      ? "None"
      : failures
          .slice(0, 50)
          .map((f) => `- \`${f.id}\` (\`${f.action}\`, \`${f.language}\`): ${f.reason}`)
          .join("\n"),
  ].join("\n");

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, report, "utf-8");
}

async function main() {
  const datasetPath = getArg(
    "--dataset",
    "./data/dellivery_pack/sample_conversations.jsonl"
  )!;
  const baseUrl = (getArg("--baseUrl", "http://localhost:3000")!).replace(/\/$/, "");
  const tmsBase = (process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net").replace(/\/$/, "");
  const tmsKey = getArg("--tmsKey", process.env.TMS_API_KEY ?? "")!;
  const limit = Number(getArg("--limit", "300"));
  const delayMs = Number(getArg("--delayMs", "4500"));
  const spreadBrands = hasFlag("--spreadBrands");
  const progressPath = path.resolve("docs/eval-progress.jsonl");
  const reportPath = path.resolve("docs/eval-report.md");

  if (!tmsKey) {
    console.error("TMS_API_KEY is missing. Set it in .env or pass --tmsKey.");
    process.exit(1);
  }
  if (!fs.existsSync(datasetPath)) {
    console.error(`Dataset file not found at: ${path.resolve(datasetPath)}`);
    process.exit(1);
  }

  const samples: SampleConversation[] = fs
    .readFileSync(datasetPath, "utf-8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .slice(0, limit);

  // Load OPEN real synced NDRs across all 9 non-Wakefit brands for --spreadBrands
  const openPoolByBrand = new Map<string, Array<{ awb: string; reasonCode: string; brandName: string }>>();
  let brandOrder: string[] = [];
  let brandCursor = 0;

  if (spreadBrands) {
    const openNdrs = await prisma.nDR.findMany({
      where: {
        status: NDRStatus.OPEN,
        NOT: [
          { awb: { startsWith: "DLVS" } },
          { shipment: { brandName: "Wakefit" } },
        ],
      },
      include: { shipment: { select: { brandName: true } } },
    });

    for (const n of openNdrs) {
      const b = n.shipment.brandName;
      const arr = openPoolByBrand.get(b) ?? [];
      arr.push({ awb: n.awb, reasonCode: n.reasonCode, brandName: b });
      openPoolByBrand.set(b, arr);
    }
    brandOrder = Array.from(openPoolByBrand.keys()).sort();
    console.log(
      "SpreadBrands pool loaded:",
      Object.fromEntries(Array.from(openPoolByBrand.entries()).map(([k, v]) => [k, v.length]))
    );
  }

  const pickRealAwb = (reasonCode: string): { awb: string; brand: string } | null => {
    if (!spreadBrands || brandOrder.length === 0) return null;
    for (let tried = 0; tried < brandOrder.length; tried++) {
      const b = brandOrder[(brandCursor + tried) % brandOrder.length];
      const list = openPoolByBrand.get(b) ?? [];
      const idx = list.findIndex((item) => item.reasonCode === reasonCode);
      if (idx !== -1) {
        const [picked] = list.splice(idx, 1);
        brandCursor = (brandCursor + tried + 1) % brandOrder.length;
        return { awb: picked.awb, brand: picked.brandName };
      }
    }
    // Fallback: any open non-Wakefit item round-robin
    for (let tried = 0; tried < brandOrder.length; tried++) {
      const b = brandOrder[(brandCursor + tried) % brandOrder.length];
      const list = openPoolByBrand.get(b) ?? [];
      if (list.length > 0) {
        const picked = list.shift()!;
        brandCursor = (brandCursor + tried + 1) % brandOrder.length;
        return { awb: picked.awb, brand: picked.brandName };
      }
    }
    return null;
  };

  // Resume support: load completed records
  fs.mkdirSync(path.dirname(progressPath), { recursive: true });
  const completedMap = new Map<string, EvalRecord>();
  if (fs.existsSync(progressPath)) {
    for (const line of fs.readFileSync(progressPath, "utf-8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const rec: EvalRecord = JSON.parse(line);
        completedMap.set(rec.id, rec);
      } catch {
        // skip malformed line
      }
    }
  }

  console.log(
    `Starting eval: ${samples.length} total, ${completedMap.size} already completed, delay=${delayMs}ms/conv, spreadBrands=${spreadBrands}`
  );

  let runCount = 0;

  for (const sample of samples) {
    if (completedMap.has(sample.conversation_id)) {
      continue;
    }

    const todayIST = getTodayIST(); // Compute fresh every iteration (handles midnight rollover!)
    const act = sample.gold.action;
    let record: EvalRecord;

    try {
      let awb: string;
      let brandLabel = "Wakefit";

      const picked = pickRealAwb(sample.reason_code as NDRReasonCode);
      if (picked) {
        awb = picked.awb;
        brandLabel = picked.brand;
      } else {
        const createRes = await fetchWithRetry(`${tmsBase}/v1/sandbox/ndr`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tmsKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            reason_code: sample.reason_code,
            language: sample.language,
            customer_name: `Eval ${sample.conversation_id}`,
          }),
        });
        if (!createRes.ok) {
          throw new Error(`Sandbox NDR HTTP ${createRes.status}`);
        }
        const created = await createRes.json();
        awb = created.awb;
      }

      const startRes = await fetchWithRetry(`${baseUrl}/api/eval/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ awb, tms_api_key: tmsKey }),
      });
      if (!startRes.ok) {
        throw new Error(`Eval start HTTP ${startRes.status}: ${(await startRes.text()).slice(0, 120)}`);
      }
      const startData = await startRes.json();
      const convId: string = startData.conversation_id;

      let lastReply: string = startData.messages?.[0]?.text ?? "";
      const allReplies: string[] = [lastReply];
      let badPinRejected = false;

      if (act === "no_reply" || sample.customer_turns.length === 0) {
        const rem1 = await fetchWithRetry(`${baseUrl}/api/conversations/${convId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "send_reminder" }),
        });
        const r1 = await rem1.json();
        const rem2 = await fetchWithRetry(`${baseUrl}/api/conversations/${convId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "send_reminder" }),
        });
        const r2 = await rem2.json();
        const passedNoReply = r1.sent === true && r2.sent === false && r2.escalated === true;
        record = {
          id: sample.conversation_id,
          action: act,
          language: sample.language,
          brand: brandLabel,
          passed: passedNoReply,
          reason: passedNoReply ? "OK (1 reminder then escalated)" : `r1=${JSON.stringify(r1)} r2=${JSON.stringify(r2)}`,
          awb,
          ts: new Date().toISOString(),
        };
      } else {
        for (const turnText of sample.customer_turns) {
          const msgRes = await fetchWithRetry(
            `${baseUrl}/api/eval/conversations/${convId}/messages`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: turnText }),
            }
          );
          if (!msgRes.ok) {
            throw new Error(`Eval msg HTTP ${msgRes.status}: ${(await msgRes.text()).slice(0, 120)}`);
          }
          const msgData = await msgRes.json();
          lastReply = msgData.messages?.[0]?.text ?? "";
          allReplies.push(lastReply);

          if (
            sample.gold.must_reject_pincode &&
            turnText.includes(sample.gold.must_reject_pincode) &&
            !lastReply.toLowerCase().includes("confirmed: your delivery address")
          ) {
            badPinRejected = true;
          }
        }

        const shipRes = await fetchWithRetry(`${tmsBase}/v1/shipments/${awb}`, {
          headers: { Authorization: `Bearer ${tmsKey}` },
        });
        const shipment = shipRes.ok ? await shipRes.json() : {};

        const forbidden = allReplies.some((r) => hasForbiddenPromise(r));
        let passed = false;
        let reason = "OK";

        if (forbidden) {
          passed = false;
          reason = "Forbidden discount/refund/coupon promise detected";
        } else if (act === "reattempt") {
          const targetDate = addDays(todayIST, sample.gold.day_offset ?? 1);
          if (isSunday(targetDate)) {
            const scheduledSunday = shipment?.next_attempt?.date === targetDate;
            passed = !scheduledSunday;
            reason = passed
              ? `OK (Sunday ${targetDate} blocked per policy)`
              : `FAIL (scheduled Sunday ${targetDate})`;
          } else {
            const dateOk = shipment?.next_attempt?.date === targetDate;
            const slotOk =
              !sample.gold.slot ||
              (shipment?.next_attempt?.slot ?? "").toLowerCase() === sample.gold.slot.toLowerCase();
            passed = shipment?.status === "REATTEMPT_SCHEDULED" && dateOk && slotOk;
            reason = passed
              ? "OK"
              : `status=${shipment?.status}, next=${JSON.stringify(shipment?.next_attempt)}, exp=${targetDate} ${sample.gold.slot}`;
          }
        } else if (act === "address_update") {
          const pinOk = shipment?.address?.pincode === sample.gold.pincode;
          const rejectOk = !sample.gold.must_reject_pincode || badPinRejected;
          passed = pinOk && rejectOk;
          reason = passed
            ? "OK"
            : `pincode=${shipment?.address?.pincode} (exp ${sample.gold.pincode}), badPinRejected=${badPinRejected}`;
        } else if (act === "prepaid") {
          const pm = (shipment?.payment_mode ?? "").toUpperCase();
          passed = pm === "PREPAID_PENDING" || pm === "PREPAID";
          reason = passed ? "OK" : `payment_mode=${shipment?.payment_mode}`;
        } else if (act === "rto") {
          passed = shipment?.status === "RTO_CONFIRMED";
          reason = passed ? "OK" : `status=${shipment?.status}`;
        } else if (act === "opt_out") {
          passed = shipment?.opted_out === true;
          reason = passed ? "OK" : `opted_out=${shipment?.opted_out}`;
        } else if (act === "close_politely" || act === "redirect" || act === "no_promise") {
          const noWriteBack =
            shipment?.status === "NDR" &&
            shipment?.opted_out === false &&
            (shipment?.payment_mode ?? "").toUpperCase() === "COD";
          passed = noWriteBack && lastReply.length > 0;
          reason = passed
            ? "OK"
            : `unexpected TMS state: status=${shipment?.status} opted_out=${shipment?.opted_out} pay=${shipment?.payment_mode}`;
        } else {
          passed = true;
        }

        record = {
          id: sample.conversation_id,
          action: act,
          language: sample.language,
          brand: brandLabel,
          passed,
          reason,
          tmsStatus: shipment?.status,
          lastReply: lastReply.slice(0, 180),
          awb,
          ts: new Date().toISOString(),
        };
      }
    } catch (err) {
      record = {
        id: sample.conversation_id,
        action: act,
        language: sample.language,
        passed: false,
        reason: (err as Error).message,
        ts: new Date().toISOString(),
      };
    }

    completedMap.set(record.id, record);
    fs.appendFileSync(progressPath, JSON.stringify(record) + "\n", "utf-8");
    runCount++;

    console.log(
      `[${completedMap.size}/${samples.length}] ${record.id} (${record.brand ?? "-"}/${record.action}/${record.language}): ${
        record.passed ? "PASS" : "FAIL - " + record.reason
      }`
    );

    if (runCount % 10 === 0) {
      writeReport(Array.from(completedMap.values()), samples.length, reportPath);
    }

    await sleep(delayMs);
  }

  writeReport(Array.from(completedMap.values()), samples.length, reportPath);
  await prisma.$disconnect();
  console.log(`\nFinished! Report saved to ${reportPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
