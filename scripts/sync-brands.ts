/**
 * Fast TMS Sync: ensures every brand (all 10 brands) has at least 50 real synced NDRs in Supabase.
 * Uses TMSClient rate limiter (30 req/min) and batched Prisma createMany/skipDuplicates.
 *
 * Usage:
 *   npx tsx scripts/sync-brands.ts --targetPerBrand 50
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

import { NDRReasonCode, NDRStatus, SupportedLanguage, TimelineEventType } from "@prisma/client";
import { prisma } from "../src/lib/db";
import { normalizeLanguageCode } from "../src/lib/ai/prompts";
import { hashPhone, maskPhoneDisplay } from "../src/lib/safety/pii";
import { TMSClient } from "../src/lib/tms/client";
import { TMSNdrEvent } from "../src/lib/tms/types";

function getArg(flag: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const VALID_REASONS = new Set([
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
]);

async function main() {
  const targetPerBrand = Number(getArg("--targetPerBrand", "50"));
  const tms = new TMSClient();

  // Check current counts per brand (excluding DLVS eval rows)
  const existingShips = await prisma.shipment.findMany({
    where: { NOT: { awb: { startsWith: "DLVS" } } },
    select: { awb: true, brandName: true },
  });
  const existingAwbs = new Set(existingShips.map((s) => s.awb));
  const brandCounts = new Map<string, number>();
  for (const s of existingShips) {
    brandCounts.set(s.brandName, (brandCounts.get(s.brandName) ?? 0) + 1);
  }

  console.log("Initial synced counts per brand:", Object.fromEntries(brandCounts));

  // Fetch pages from live TMS until all 10 brands reach targetPerBrand (or pages exhausted)
  const EXPECTED_BRAND_COUNT = 10;
  const toInsert: TMSNdrEvent[] = [];
  let page: number | null = 1;
  let pagesFetched = 0;

  while (page !== null && pagesFetched < 30) {
    const res = await tms.getNdrs({ status: "open", page, perPage: 50 });
    pagesFetched++;

    for (const ev of res.items) {
      if (existingAwbs.has(ev.awb)) continue;
      const brandName = ev.brand_name ?? ev.brand ?? "D2C Brand";
      const currentCount = brandCounts.get(brandName) ?? 0;
      if (currentCount >= targetPerBrand) continue;

      existingAwbs.add(ev.awb);
      brandCounts.set(brandName, currentCount + 1);
      toInsert.push(ev);
    }

    const allDone =
      brandCounts.size >= EXPECTED_BRAND_COUNT &&
      Array.from(brandCounts.values()).every((c) => c >= targetPerBrand);

    console.log(
      `Page ${page} fetched (queued=${toInsert.length}, brands=${brandCounts.size}, min=${Math.min(...brandCounts.values())})`
    );

    if (allDone) break;
    page = res.nextPage;
  }

  if (toInsert.length === 0) {
    console.log("All brands already have >= target NDRs!");
    await prisma.$disconnect();
    return;
  }

  console.log(`Batch inserting ${toInsert.length} real NDRs into Supabase...`);

  // 1. Upsert unique BrandConfigurations
  const uniqueBrands = new Map<string, { brandCode: string; brandName: string; defaultLanguage: SupportedLanguage }>();
  for (const ev of toInsert) {
    const brandName = ev.brand_name ?? ev.brand ?? "D2C Brand";
    const brandCode = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (!uniqueBrands.has(brandCode)) {
      uniqueBrands.set(brandCode, {
        brandCode,
        brandName,
        defaultLanguage: normalizeLanguageCode(ev.customer?.preferred_language ?? ev.language) as SupportedLanguage,
      });
    }
  }
  await prisma.brandConfiguration.createMany({
    data: Array.from(uniqueBrands.values()),
    skipDuplicates: true,
  });
  const allBrandConfigs = await prisma.brandConfiguration.findMany();
  const brandIdByCode = new Map(allBrandConfigs.map((b) => [b.brandCode, b.id]));

  // 2. Bulk insert Customers & load map of phoneHash -> id
  const customerRows = toInsert.map((ev) => {
    const rawPhone = ev.customer?.phone ?? ev.customer_phone ?? `awb:${ev.awb}`;
    return {
      name: ev.customer?.name ?? ev.customer_name ?? "Customer",
      phoneHash: hashPhone(rawPhone),
      phoneMasked: maskPhoneDisplay(rawPhone),
      phoneEncrypted: Buffer.from(rawPhone).toString("base64"),
      preferredLanguage: normalizeLanguageCode(
        ev.customer?.preferred_language ?? ev.language
      ) as SupportedLanguage,
    };
  });
  await prisma.customer.createMany({ data: customerRows, skipDuplicates: true });
  const phoneHashes = Array.from(new Set(customerRows.map((c) => c.phoneHash)));
  const customers = await prisma.customer.findMany({
    where: { phoneHash: { in: phoneHashes } },
    select: { id: true, phoneHash: true },
  });
  const custIdByHash = new Map(customers.map((c) => [c.phoneHash, c.id]));

  // 3. Bulk insert Shipments & load map of awb -> id
  const shipmentRows = toInsert.map((ev) => {
    const rawPhone = ev.customer?.phone ?? ev.customer_phone ?? `awb:${ev.awb}`;
    const phoneHash = hashPhone(rawPhone);
    const brandName = ev.brand_name ?? ev.brand ?? "D2C Brand";
    const brandCode = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      awb: ev.awb,
      orderId: ev.order_id ?? null,
      brandCode,
      brandName,
      paymentMode: (ev.payment_mode ?? "COD").toUpperCase(),
      codAmount: ev.cod_amount ?? 0,
      currentStatus: ev.status ?? "NDR",
      addressLine1: ev.address?.line1 ?? null,
      landmark: ev.address?.landmark ?? null,
      city: ev.address?.city ?? null,
      pincode: ev.address?.pincode ?? null,
      tmsRawJson: ev as object,
      customerId: custIdByHash.get(phoneHash)!,
      brandConfigId: brandIdByCode.get(brandCode) ?? null,
    };
  });
  await prisma.shipment.createMany({ data: shipmentRows, skipDuplicates: true });
  const insertedShips = await prisma.shipment.findMany({
    where: { awb: { in: toInsert.map((e) => e.awb) } },
    select: { id: true, awb: true },
  });
  const shipIdByAwb = new Map(insertedShips.map((s) => [s.awb, s.id]));

  // 4. Bulk insert NDRs & Timelines
  const ndrRows = toInsert.map((ev) => {
    const reasonUpper = (ev.reason_code ?? "").toUpperCase();
    const reasonCode = (VALID_REASONS.has(reasonUpper)
      ? reasonUpper
      : "CUSTOMER_NOT_REACHABLE") as NDRReasonCode;
    return {
      externalNdrId: ev.id ?? ev.ndr_id ?? `ndr-${ev.awb}`,
      shipmentId: shipIdByAwb.get(ev.awb)!,
      awb: ev.awb,
      reasonCode,
      reasonRaw: ev.courier_remark ?? ev.reason ?? reasonCode,
      status: NDRStatus.OPEN,
      attemptNumber: ev.attempt_no ?? ev.attempt_number ?? 1,
      ndrCreatedAt: ev.attempted_at ? new Date(ev.attempted_at) : new Date(),
    };
  });
  await prisma.nDR.createMany({ data: ndrRows, skipDuplicates: true });

  const timelineRows = ndrRows.map((n) => ({
    shipmentId: n.shipmentId,
    awb: n.awb,
    eventType: TimelineEventType.NDR_CREATED,
    title: `NDR Synced from TMS (${n.reasonCode})`,
    actor: "TMS",
    occurredAt: n.ndrCreatedAt,
  }));
  await prisma.shipmentTimeline.createMany({ data: timelineRows });

  console.log("Final synced counts per brand:", Object.fromEntries(brandCounts));
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
