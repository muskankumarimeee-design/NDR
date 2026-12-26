import { NextRequest, NextResponse } from "next/server";
import { NDRReasonCode, NDRStatus, SupportedLanguage, TimelineEventType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPhone, maskPhoneDisplay } from "@/lib/safety/pii";
import { normalizeLanguageCode } from "@/lib/ai/prompts";
import { TMSClient } from "@/lib/tms/client";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const apiKey = body.tms_api_key || process.env.TMS_API_KEY;
    const maxPages = Number(body.max_pages ?? 2);
    const tms = new TMSClient({ apiKey });

    const ndrEvents: Awaited<ReturnType<typeof tms.fetchAllNdrs>> = [];
    let page: number | null = 1;
    let fetchedPages = 0;
    while (page !== null && fetchedPages < maxPages) {
      const res = await tms.getNdrs({ status: "open", page, perPage: 50 });
      ndrEvents.push(...res.items);
      page = res.nextPage;
      fetchedPages++;
    }
    let syncedCount = 0;

    for (const ev of ndrEvents) {
      const rawPhone = ev.customer?.phone ?? ev.customer_phone ?? "9999999999";
      const phoneHash = hashPhone(rawPhone);
      const lang = normalizeLanguageCode(
        ev.customer?.preferred_language ?? ev.language
      ) as SupportedLanguage;
      const brandName = ev.brand_name ?? ev.brand ?? "D2C Brand";
      const brandCode = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const customerName = ev.customer?.name ?? ev.customer_name ?? "Customer";
      const reasonCode = ([
        "CUSTOMER_NOT_REACHABLE",
        "ADDRESS_ISSUE",
        "FUTURE_DELIVERY_REQUESTED",
        "CUSTOMER_REFUSED",
        "COD_NOT_READY",
      ].includes(ev.reason_code?.toUpperCase())
        ? ev.reason_code.toUpperCase()
        : "CUSTOMER_NOT_REACHABLE") as NDRReasonCode;

      const brandConfig = await prisma.brandConfiguration.upsert({
        where: { brandCode },
        update: { brandName },
        create: {
          brandCode,
          brandName,
          defaultLanguage: lang,
        },
      });

      const customer = await prisma.customer.upsert({
        where: { phoneHash },
        update: { name: customerName, preferredLanguage: lang },
        create: {
          name: customerName,
          phoneHash,
          phoneMasked: maskPhoneDisplay(rawPhone),
          phoneEncrypted: Buffer.from(rawPhone).toString("base64"),
          preferredLanguage: lang,
        },
      });

      const shipment = await prisma.shipment.upsert({
        where: { awb: ev.awb },
        update: {
          currentStatus: ev.status ?? "NDR",
          brandConfigId: brandConfig.id,
          addressLine1: ev.address?.line1,
          landmark: ev.address?.landmark,
          city: ev.address?.city,
          pincode: ev.address?.pincode,
          tmsRawJson: ev as object,
        },
        create: {
          awb: ev.awb,
          orderId: ev.order_id,
          brandCode,
          brandName,
          paymentMode: (ev.payment_mode ?? "COD").toUpperCase(),
          codAmount: ev.cod_amount ?? 0,
          currentStatus: ev.status ?? "NDR",
          addressLine1: ev.address?.line1,
          landmark: ev.address?.landmark,
          city: ev.address?.city,
          pincode: ev.address?.pincode,
          tmsRawJson: ev as object,
          customerId: customer.id,
          brandConfigId: brandConfig.id,
        },
      });

      const externalNdrId = ev.id ?? ev.ndr_id ?? `ndr-${ev.awb}`;
      const existingNdr = await prisma.nDR.findUnique({ where: { externalNdrId } });
      if (!existingNdr) {
        await prisma.nDR.create({
          data: {
            externalNdrId,
            shipmentId: shipment.id,
            awb: ev.awb,
            reasonCode,
            reasonRaw: ev.courier_remark ?? ev.reason ?? reasonCode,
            status: NDRStatus.OPEN,
            attemptNumber: ev.attempt_no ?? ev.attempt_number ?? 1,
            ndrCreatedAt: ev.attempted_at ? new Date(ev.attempted_at) : new Date(),
          },
        });
        await prisma.shipmentTimeline.create({
          data: {
            shipmentId: shipment.id,
            awb: ev.awb,
            eventType: TimelineEventType.NDR_CREATED,
            title: `NDR Synced from TMS (${reasonCode})`,
            actor: "TMS",
          },
        });
      }
      syncedCount++;
    }

    return NextResponse.json({ synced: syncedCount });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message ?? "Failed to sync NDRs from TMS" },
      { status: 500 }
    );
  }
}
