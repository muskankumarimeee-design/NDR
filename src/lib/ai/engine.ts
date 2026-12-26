import {
  ConversationStatus,
  DeliverySlot,
  MessageSender,
  NDRReasonCode,
  NDRStatus,
  SupportedLanguage,
  TimelineEventType,
  TMSOperationStatus,
  TMSOperationType,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  hashPhone,
  logSafeEvent,
  maskAddressDisplay,
  maskPhoneDisplay,
  maskPIIForAI,
} from "@/lib/safety/pii";
import {
  getValidReattemptDatesIST,
  isStopCommand,
  normalizeSlot,
  sanitizeAgentReply,
  validateReattemptDateIST,
} from "@/lib/safety/rules";
import { TMSClient } from "@/lib/tms/client";
import { TMSApiError, TMSShipment } from "@/lib/tms/types";
import { generateDecisionJSON } from "./llm";
import { buildOpeningMessage, buildSystemPrompt, normalizeLanguageCode } from "./prompts";
import { AgentDecision, AgentDecisionSchema, LanguageCode } from "./schemas";

function toPrismaLanguage(lang: LanguageCode): SupportedLanguage {
  return lang as SupportedLanguage;
}

function toPrismaSlot(slot: string): DeliverySlot {
  return slot.toUpperCase() as DeliverySlot;
}

function toPrismaReasonCode(code?: string | null): NDRReasonCode {
  const valid = [
    "CUSTOMER_NOT_REACHABLE",
    "ADDRESS_ISSUE",
    "FUTURE_DELIVERY_REQUESTED",
    "CUSTOMER_REFUSED",
    "COD_NOT_READY",
  ];
  const upper = (code ?? "CUSTOMER_NOT_REACHABLE").toUpperCase();
  return (valid.includes(upper) ? upper : "CUSTOMER_NOT_REACHABLE") as NDRReasonCode;
}

export async function startNdrConversation(params: {
  awb: string;
  tmsApiKeyOverride?: string;
  isEval?: boolean;
}) {
  const tms = new TMSClient({ apiKey: params.tmsApiKeyOverride });

  // Fetch shipment & NDR details from TMS
  const shipmentData: TMSShipment = await tms.getShipment(params.awb);
  const ndrRes = await tms.getNdrs({ awb: params.awb });
  const ndrEvent = ndrRes.items[0];

  const rawPhoneFromTms =
    shipmentData.customer_phone ??
    ndrEvent?.customer?.phone ??
    ndrEvent?.customer_phone ??
    null;
  const rawPhone = rawPhoneFromTms ?? `awb:${params.awb}`;
  const phoneHash = hashPhone(rawPhone);

  // Check if customer already opted out in DB or TMS.
  // In eval mode, sandbox NDRs clone a shared fixture phone number, so scope opt-out check by AWB.
  const existingOptOut = await prisma.optOut.findFirst({
    where:
      !params.isEval && rawPhoneFromTms
        ? { OR: [{ phoneHash }, { awb: params.awb }] }
        : { awb: params.awb },
  });
  if (existingOptOut || shipmentData.opted_out === true) {
    throw new Error("Customer has opted out of automated communications (STOP recorded)");
  }

  const brandName =
    shipmentData.brand_name ??
    shipmentData.brand ??
    ndrEvent?.brand_name ??
    ndrEvent?.brand ??
    "D2C Brand";
  const brandCode = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const lang = normalizeLanguageCode(
    shipmentData.language ?? ndrEvent?.customer?.preferred_language ?? ndrEvent?.language
  );
  const reasonCode = toPrismaReasonCode(shipmentData.reason_code ?? ndrEvent?.reason_code);
  const customerName =
    shipmentData.customer_name ??
    ndrEvent?.customer?.name ??
    ndrEvent?.customer_name ??
    "Customer";

  const brandConfig = await prisma.brandConfiguration.upsert({
    where: { brandCode },
    update: { brandName },
    create: {
      brandCode,
      brandName,
      defaultLanguage: toPrismaLanguage(lang),
    },
  });

  const customer = await prisma.customer.upsert({
    where: { phoneHash },
    update: { name: customerName, preferredLanguage: toPrismaLanguage(lang) },
    create: {
      name: customerName,
      phoneHash,
      phoneMasked: maskPhoneDisplay(rawPhone),
      phoneEncrypted: Buffer.from(rawPhone).toString("base64"),
      preferredLanguage: toPrismaLanguage(lang),
    },
  });

  const shipment = await prisma.shipment.upsert({
    where: { awb: params.awb },
    update: {
      currentStatus: shipmentData.status,
      paymentMode: (shipmentData.payment_mode ?? "COD").toUpperCase(),
      codAmount: shipmentData.cod_amount ?? ndrEvent?.cod_amount ?? 0,
      addressLine1: shipmentData.address?.line1,
      landmark: shipmentData.address?.landmark,
      city: shipmentData.address?.city,
      state: shipmentData.address?.state,
      pincode: shipmentData.address?.pincode,
      tmsRawJson: shipmentData as object,
    },
    create: {
      awb: params.awb,
      orderId: shipmentData.order_id ?? ndrEvent?.order_id,
      brandCode,
      brandName,
      paymentMode: (shipmentData.payment_mode ?? "COD").toUpperCase(),
      codAmount: shipmentData.cod_amount ?? ndrEvent?.cod_amount ?? 0,
      currentStatus: shipmentData.status,
      addressLine1: shipmentData.address?.line1,
      landmark: shipmentData.address?.landmark,
      city: shipmentData.address?.city,
      state: shipmentData.address?.state,
      pincode: shipmentData.address?.pincode,
      tmsRawJson: shipmentData as object,
      customerId: customer.id,
      brandConfigId: brandConfig.id,
    },
  });

  const ndr = await prisma.nDR.upsert({
    where: { externalNdrId: ndrEvent?.id ?? ndrEvent?.ndr_id ?? `ndr-${params.awb}` },
    update: {
      reasonCode,
      status: NDRStatus.CONTACTED,
    },
    create: {
      externalNdrId: ndrEvent?.id ?? ndrEvent?.ndr_id ?? `ndr-${params.awb}`,
      shipmentId: shipment.id,
      awb: params.awb,
      reasonCode,
      reasonRaw: ndrEvent?.courier_remark ?? ndrEvent?.reason ?? reasonCode,
      status: NDRStatus.CONTACTED,
      attemptNumber: ndrEvent?.attempt_no ?? ndrEvent?.attempt_number ?? 1,
    },
  });

  const openingText = buildOpeningMessage({
    language: lang,
    customerName,
    brandName,
    awb: params.awb,
    reasonCode,
    codAmount: shipment.codAmount,
  });

  const conversation = await prisma.conversation.create({
    data: {
      shipmentId: shipment.id,
      ndrId: ndr.id,
      customerId: customer.id,
      awb: params.awb,
      language: toPrismaLanguage(lang),
      status: ConversationStatus.WAITING_CUSTOMER,
      isEval: Boolean(params.isEval),
      tmsApiKeyOverride: params.tmsApiKeyOverride,
      lastAgentMsgAt: new Date(),
      messages: {
        create: {
          sender: MessageSender.AI,
          content: openingText,
          maskedContent: maskPIIForAI(openingText),
          language: toPrismaLanguage(lang),
        },
      },
      outcome: {
        create: {
          actionType: "PENDING",
          reasonCode,
          language: toPrismaLanguage(lang),
        },
      },
    },
    include: {
      messages: true,
    },
  });

  await prisma.shipmentTimeline.createMany({
    data: [
      {
        shipmentId: shipment.id,
        awb: params.awb,
        eventType: TimelineEventType.NDR_CREATED,
        title: `NDR Recorded (${reasonCode})`,
        description: `Attempt #${ndr.attemptNumber} failed with reason ${reasonCode}`,
        actor: "TMS",
      },
      {
        shipmentId: shipment.id,
        awb: params.awb,
        eventType: TimelineEventType.CUSTOMER_CONTACTED,
        title: `Customer Contacted (${lang})`,
        description: `Initial WhatsApp rescue message sent to ${customer.phoneMasked}`,
        actor: "AI",
      },
    ],
  });

  logSafeEvent("conversation_started", {
    conversationId: conversation.id,
    awb: params.awb,
    reasonCode,
    language: lang,
  });

  return {
    conversationId: conversation.id,
    messages: [{ text: openingText }],
  };
}

export async function processCustomerMessage(params: {
  conversationId: string;
  customerText: string;
}): Promise<{ messages: Array<{ text: string }>; action: string }> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: params.conversationId },
    include: {
      shipment: true,
      ndr: true,
      customer: true,
      messages: { orderBy: { createdAt: "asc" }, take: 20 },
      outcome: true,
    },
  });

  if (!conversation) {
    throw new Error(`Conversation ${params.conversationId} not found`);
  }

  // Hard block if already opted out
  if (conversation.status === ConversationStatus.OPTED_OUT) {
    return { messages: [], action: "OPTED_OUT_BLOCKED" };
  }

  // Save incoming customer message
  await prisma.message.create({
    data: {
      conversationId: conversation.id,
      sender: MessageSender.CUSTOMER,
      content: params.customerText,
      maskedContent: maskPIIForAI(params.customerText),
    },
  });

  await prisma.shipmentTimeline.create({
    data: {
      shipmentId: conversation.shipmentId,
      awb: conversation.awb,
      eventType: TimelineEventType.CUSTOMER_REPLIED,
      title: "Customer Replied",
      description: `Message received (${maskPIIForAI(params.customerText).slice(0, 80)})`,
      actor: "CUSTOMER",
    },
  });

  const tms = new TMSClient({
    apiKey: conversation.tmsApiKeyOverride ?? undefined,
  });

  // 1. Immediate STOP handling
  if (isStopCommand(params.customerText)) {
    const idempotencyKey = `optout-${conversation.awb}`;
    let tmsSynced = false;
    try {
      await tms.optOut(conversation.awb, idempotencyKey);
      tmsSynced = true;
      await prisma.tMSOperation.create({
        data: {
          shipmentId: conversation.shipmentId,
          awb: conversation.awb,
          operationType: TMSOperationType.OPT_OUT,
          idempotencyKey,
          requestPayload: {},
          status: TMSOperationStatus.SUCCEEDED,
        },
      });
    } catch (err) {
      await prisma.tMSOperation.create({
        data: {
          shipmentId: conversation.shipmentId,
          awb: conversation.awb,
          operationType: TMSOperationType.OPT_OUT,
          idempotencyKey,
          requestPayload: {},
          status: TMSOperationStatus.FAILED,
          errorMessage: (err as Error).message,
        },
      });
    }

    await prisma.optOut.upsert({
      where: { phoneHash: conversation.customer.phoneHash },
      update: { awb: conversation.awb, tmsSynced },
      create: {
        customerId: conversation.customerId,
        phoneHash: conversation.customer.phoneHash,
        awb: conversation.awb,
        tmsSynced,
      },
    });

    const stopReply =
      "You have been opted out. We will not send any further automated messages regarding this shipment.";

    await prisma.$transaction([
      prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          status: ConversationStatus.OPTED_OUT,
          lastCustomerMsgAt: new Date(),
          lastAgentMsgAt: new Date(),
        },
      }),
      ...(conversation.ndrId
        ? [
            prisma.nDR.update({
              where: { id: conversation.ndrId },
              data: { status: NDRStatus.OPTED_OUT, resolvedAt: new Date() },
            }),
          ]
        : []),
      prisma.conversationOutcome.upsert({
        where: { conversationId: conversation.id },
        update: { actionType: "OPT_OUT", optedOut: true },
        create: {
          conversationId: conversation.id,
          actionType: "OPT_OUT",
          language: conversation.language,
          optedOut: true,
        },
      }),
      prisma.message.create({
        data: {
          conversationId: conversation.id,
          sender: MessageSender.AI,
          content: stopReply,
          maskedContent: stopReply,
          language: conversation.language,
        },
      }),
      prisma.shipmentTimeline.createMany({
        data: [
          {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            eventType: TimelineEventType.OPT_OUT_RECORDED,
            title: "Customer Opted Out (STOP)",
            description: `TMS opt-out synced: ${tmsSynced}`,
            actor: "AI",
          },
          {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            eventType: TimelineEventType.FINAL_OUTCOME,
            title: "Final Outcome: OPT_OUT",
            actor: "SYSTEM",
          },
        ],
      }),
    ]);

    return { messages: [{ text: stopReply }], action: "OPT_OUT" };
  }

  // 2. If human takeover is active, do not auto-reply
  if (conversation.humanTakeover) {
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastCustomerMsgAt: new Date() },
    });
    return { messages: [], action: "HUMAN_TAKEOVER_ACTIVE" };
  }

  // 3. Build PII-masked history for Claude
  const reasonCode = conversation.ndr?.reasonCode ?? "CUSTOMER_NOT_REACHABLE";
  const systemPrompt = buildSystemPrompt({
    reasonCode,
    brandName: conversation.shipment.brandName,
    awb: conversation.awb,
    currentLanguage: conversation.language as LanguageCode,
    refusalClarified: conversation.refusalClarified,
    paymentMode: conversation.shipment.paymentMode,
  });

  const historyMessages = conversation.messages.map((m) => ({
    role: (m.sender === MessageSender.CUSTOMER ? "user" : "assistant") as "user" | "assistant",
    content:
      m.sender === MessageSender.CUSTOMER && reasonCode !== "ADDRESS_ISSUE"
        ? maskPIIForAI(m.content)
        : m.content,
  }));

  // Append latest customer message (mask phone/email; keep address text only when ADDRESS_ISSUE so extractor can parse it)
  historyMessages.push({
    role: "user",
    content:
      reasonCode === "ADDRESS_ISSUE"
        ? params.customerText.replace(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, "[PHONE_MASKED]")
        : maskPIIForAI(params.customerText),
  });

  logSafeEvent("llm_call_start", {
    conversationId: conversation.id,
    awb: conversation.awb,
    maskedStoredAddress: maskAddressDisplay(conversation.shipment.addressLine1),
  });

  const llmRes = await generateDecisionJSON({
    systemPrompt,
    messages: historyMessages,
  });

  logSafeEvent("llm_call_done", {
    conversationId: conversation.id,
    provider: llmRes.provider,
    model: llmRes.model,
  });

  const rawText = llmRes.rawText;

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("Claude did not return valid JSON decision");
  }

  const decision: AgentDecision = AgentDecisionSchema.parse(JSON.parse(jsonMatch[0]));
  const detectedLang = toPrismaLanguage(decision.detected_language);

  let finalReply = decision.reply_draft;
  let paymentLinkReturned: string | null = null;
  let newConvStatus: ConversationStatus = ConversationStatus.WAITING_CUSTOMER;
  let newNdrStatus: NDRStatus = NDRStatus.IN_PROGRESS;
  let refusalClarified = conversation.refusalClarified;
  let humanTakeover = false;

  // 4. Deterministic rule enforcement & TMS write-back
  if (decision.action === "SCHEDULE_REATTEMPT") {
    const dateCheck = validateReattemptDateIST(decision.reattempt_date ?? "");
    const slot = normalizeSlot(decision.reattempt_slot);

    if (!dateCheck.valid || !slot) {
      const validDates = getValidReattemptDatesIST()
        .map((d) => `${d.date} (${d.weekday})`)
        .join(", ");
      finalReply =
        dateCheck.reason === "SUNDAY_NOT_ALLOWED"
          ? `We do not deliver on Sundays. Please choose another date from: ${validDates} and a slot (morning, afternoon, or evening).`
          : `Please share a valid delivery date from: ${validDates} and a preferred slot (morning, afternoon, or evening).`;
    } else {
      const idempotencyKey = `reattempt-${conversation.awb}-${dateCheck.normalizedDate}-${slot}`;
      try {
        const res = await tms.scheduleReattempt(
          conversation.awb,
          {
            date: dateCheck.normalizedDate!,
            slot,
            note: `AI NDR Rescue (${reasonCode})`,
          },
          idempotencyKey
        );

        await prisma.tMSOperation.upsert({
          where: { idempotencyKey },
          update: { status: TMSOperationStatus.SUCCEEDED, responseBody: res.data as object },
          create: {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            operationType: TMSOperationType.REATTEMPT,
            idempotencyKey,
            requestPayload: { date: dateCheck.normalizedDate, slot },
            status: TMSOperationStatus.SUCCEEDED,
            responseBody: res.data as object,
          },
        });

        await prisma.conversationOutcome.upsert({
          where: { conversationId: conversation.id },
          update: {
            actionType: "REATTEMPT",
            language: detectedLang,
            reattemptDate: dateCheck.normalizedDate,
            reattemptSlot: toPrismaSlot(slot),
          },
          create: {
            conversationId: conversation.id,
            actionType: "REATTEMPT",
            reasonCode: toPrismaReasonCode(reasonCode),
            language: detectedLang,
            reattemptDate: dateCheck.normalizedDate,
            reattemptSlot: toPrismaSlot(slot),
          },
        });

        await prisma.shipmentTimeline.createMany({
          data: [
            {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              eventType: TimelineEventType.TMS_WRITE_BACK,
              title: "TMS Reattempt Write-Back Succeeded",
              description: `Date: ${dateCheck.normalizedDate}, Slot: ${slot}`,
              actor: "TMS",
            },
            {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              eventType: TimelineEventType.REATTEMPT_SCHEDULED,
              title: `Delivery Reattempt Scheduled (${dateCheck.normalizedDate} ${slot})`,
              actor: "AI",
            },
            {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              eventType: TimelineEventType.FINAL_OUTCOME,
              title: "Final Outcome: RESCUED (REATTEMPT)",
              actor: "SYSTEM",
            },
          ],
        });

        newConvStatus = ConversationStatus.RESOLVED;
        newNdrStatus = NDRStatus.RESCUED;
        finalReply = `${decision.reply_draft} Confirmed: Your delivery is scheduled for ${dateCheck.normalizedDate} (${slot}).`;
      } catch (err) {
        await handleTmsWriteFailure(conversation.shipmentId, conversation.awb, TMSOperationType.REATTEMPT, idempotencyKey, err);
        finalReply =
          "We could not confirm the reattempt with our delivery system right now. Our operations team has been notified to assist you.";
        newConvStatus = ConversationStatus.ESCALATED;
        newNdrStatus = NDRStatus.ESCALATED;
        humanTakeover = true;
      }
    }
  } else if (decision.action === "UPDATE_ADDRESS") {
    const addr = decision.address;
    const pincode = addr?.pincode?.replace(/\D/g, "") ?? "";
    const line1 = [addr?.house_number, addr?.line1].filter(Boolean).join(", ").trim();
    const city = addr?.city?.trim() || conversation.shipment.city || "";

    if (!line1 || !addr?.landmark || !city || pincode.length !== 6) {
      finalReply =
        "To update your delivery address, please provide your house/flat number, street/address, landmark, and a valid 6-digit pincode.";
    } else {
      const pinCheck = await tms.checkPincode(pincode);
      if (!pinCheck.serviceable) {
        await prisma.conversationOutcome.upsert({
          where: { conversationId: conversation.id },
          update: {
            actionType: "PINCODE_UNSERVICEABLE",
            updatedPincode: pincode,
            pincodeServiceable: false,
            language: detectedLang,
          },
          create: {
            conversationId: conversation.id,
            actionType: "PINCODE_UNSERVICEABLE",
            reasonCode: toPrismaReasonCode(reasonCode),
            language: detectedLang,
            updatedPincode: pincode,
            pincodeServiceable: false,
          },
        });
        finalReply = `Sorry, pincode ${pincode} is currently not serviceable for delivery. Please provide an alternate serviceable address and pincode, or let us know if you'd like to speak with our operations team.`;
      } else {
        const idempotencyKey = `address-${conversation.awb}-${pincode}`;
        try {
          await tms.updateAddress(
            conversation.awb,
            {
              line1,
              landmark: addr.landmark,
              city,
              pincode,
            },
            idempotencyKey
          );

          await prisma.shipment.update({
            where: { id: conversation.shipmentId },
            data: {
              addressLine1: line1,
              landmark: addr.landmark,
              city,
              pincode,
            },
          });

          await prisma.tMSOperation.upsert({
            where: { idempotencyKey },
            update: { status: TMSOperationStatus.SUCCEEDED },
            create: {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              operationType: TMSOperationType.UPDATE_ADDRESS,
              idempotencyKey,
              requestPayload: { line1, landmark: addr.landmark, city, pincode },
              status: TMSOperationStatus.SUCCEEDED,
            },
          });

          await prisma.conversationOutcome.upsert({
            where: { conversationId: conversation.id },
            update: {
              actionType: "ADDRESS_UPDATE",
              language: detectedLang,
              updatedLine1: line1,
              updatedLandmark: addr.landmark,
              updatedCity: city,
              updatedPincode: pincode,
              pincodeServiceable: true,
            },
            create: {
              conversationId: conversation.id,
              actionType: "ADDRESS_UPDATE",
              reasonCode: toPrismaReasonCode(reasonCode),
              language: detectedLang,
              updatedLine1: line1,
              updatedLandmark: addr.landmark,
              updatedCity: city,
              updatedPincode: pincode,
              pincodeServiceable: true,
            },
          });

          await prisma.shipmentTimeline.createMany({
            data: [
              {
                shipmentId: conversation.shipmentId,
                awb: conversation.awb,
                eventType: TimelineEventType.TMS_WRITE_BACK,
                title: "TMS Address Update Succeeded",
                description: `Updated pincode ${pincode}, city ${city}`,
                actor: "TMS",
              },
              {
                shipmentId: conversation.shipmentId,
                awb: conversation.awb,
                eventType: TimelineEventType.ADDRESS_UPDATED,
                title: "Delivery Address Verified & Updated",
                actor: "AI",
              },
              {
                shipmentId: conversation.shipmentId,
                awb: conversation.awb,
                eventType: TimelineEventType.FINAL_OUTCOME,
                title: "Final Outcome: RESCUED (ADDRESS_UPDATE)",
                actor: "SYSTEM",
              },
            ],
          });

          newConvStatus = ConversationStatus.RESOLVED;
          newNdrStatus = NDRStatus.RESCUED;
          finalReply = `${decision.reply_draft} Confirmed: Your delivery address for ${pincode} has been updated and verified.`;
        } catch (err) {
          await handleTmsWriteFailure(conversation.shipmentId, conversation.awb, TMSOperationType.UPDATE_ADDRESS, idempotencyKey, err);
          finalReply =
            "We encountered an issue updating your address in our system. Our operations team will follow up shortly.";
          newConvStatus = ConversationStatus.ESCALATED;
          newNdrStatus = NDRStatus.ESCALATED;
          humanTakeover = true;
        }
      }
    }
  } else if (decision.action === "CONVERT_PREPAID") {
    const idempotencyKey = `prepaid-${conversation.awb}`;
    try {
      const res = await tms.convertToPrepaid(conversation.awb, { mode: "prepaid" }, idempotencyKey);
      paymentLinkReturned = res.data?.payment_link ?? null;

      await prisma.shipment.update({
        where: { id: conversation.shipmentId },
        data: { paymentMode: "PREPAID" },
      });

      await prisma.tMSOperation.upsert({
        where: { idempotencyKey },
        update: { status: TMSOperationStatus.SUCCEEDED, responseBody: res.data as object },
        create: {
          shipmentId: conversation.shipmentId,
          awb: conversation.awb,
          operationType: TMSOperationType.PAYMENT_MODE,
          idempotencyKey,
          requestPayload: { mode: "prepaid" },
          status: TMSOperationStatus.SUCCEEDED,
          responseBody: res.data as object,
        },
      });

      await prisma.conversationOutcome.upsert({
        where: { conversationId: conversation.id },
        update: {
          actionType: "PREPAID_CONVERSION",
          language: detectedLang,
          prepaidPaymentLink: paymentLinkReturned,
        },
        create: {
          conversationId: conversation.id,
          actionType: "PREPAID_CONVERSION",
          reasonCode: toPrismaReasonCode(reasonCode),
          language: detectedLang,
          prepaidPaymentLink: paymentLinkReturned,
        },
      });

      await prisma.shipmentTimeline.createMany({
        data: [
          {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            eventType: TimelineEventType.TMS_WRITE_BACK,
            title: "TMS Prepaid Conversion Succeeded",
            actor: "TMS",
          },
          {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            eventType: TimelineEventType.PREPAID_LINK_SENT,
            title: "Order Converted to Prepaid",
            description: paymentLinkReturned ? "Payment link issued by TMS" : "Converted to prepaid in TMS",
            actor: "AI",
          },
          {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            eventType: TimelineEventType.FINAL_OUTCOME,
            title: "Final Outcome: RESCUED (PREPAID)",
            actor: "SYSTEM",
          },
        ],
      });

      newConvStatus = ConversationStatus.RESOLVED;
      newNdrStatus = NDRStatus.RESCUED;
      finalReply = paymentLinkReturned
        ? `${decision.reply_draft} Your order has been converted to prepaid. Payment link: ${paymentLinkReturned}`
        : `${decision.reply_draft} Your order has been converted to prepaid in our system.`;
    } catch (err) {
      await handleTmsWriteFailure(conversation.shipmentId, conversation.awb, TMSOperationType.PAYMENT_MODE, idempotencyKey, err);
      finalReply =
        "We could not generate the prepaid payment link right now. Our operations team has been notified.";
      newConvStatus = ConversationStatus.ESCALATED;
      newNdrStatus = NDRStatus.ESCALATED;
      humanTakeover = true;
    }
  } else if (decision.action === "INITIATE_RTO") {
    if (!conversation.refusalClarified) {
      refusalClarified = true;
      finalReply =
        detectedLang === "HI"
          ? "क्या आप वाकई इस ऑर्डर को कैंसल कर वापस (RTO) भेजना चाहते हैं? कृपया हाँ या नहीं में पुष्टि करें।"
          : detectedLang === "HINGLISH"
            ? "Kya aap confirm karte hain ki aap yeh order cancel karke return (RTO) karna chahte hain? Please haan ya nahi batayein."
            : detectedLang === "TA"
              ? "இந்த ஆர்டரை நிச்சயமாக ரத்து செய்து திருப்பி (RTO) அனுப்ப விரும்புகிறீர்களா? தயவுசெய்து உறுதிப்படுத்தவும்."
              : "Just to confirm once before returning the shipment (RTO) — are you sure you do not want this order delivered?";
    } else {
      const idempotencyKey = `rto-${conversation.awb}`;
      const rtoReason = decision.rto_reason ?? "Customer confirmed refusal";
      try {
        await tms.initiateRto(conversation.awb, { reason: rtoReason }, idempotencyKey);

        await prisma.tMSOperation.upsert({
          where: { idempotencyKey },
          update: { status: TMSOperationStatus.SUCCEEDED },
          create: {
            shipmentId: conversation.shipmentId,
            awb: conversation.awb,
            operationType: TMSOperationType.RTO,
            idempotencyKey,
            requestPayload: { reason: rtoReason },
            status: TMSOperationStatus.SUCCEEDED,
          },
        });

        await prisma.conversationOutcome.upsert({
          where: { conversationId: conversation.id },
          update: {
            actionType: "RTO",
            language: detectedLang,
            rtoReason,
          },
          create: {
            conversationId: conversation.id,
            actionType: "RTO",
            reasonCode: toPrismaReasonCode(reasonCode),
            language: detectedLang,
            rtoReason,
          },
        });

        await prisma.shipmentTimeline.createMany({
          data: [
            {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              eventType: TimelineEventType.TMS_WRITE_BACK,
              title: "TMS RTO Initiated",
              description: rtoReason,
              actor: "TMS",
            },
            {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              eventType: TimelineEventType.RTO_INITIATED,
              title: "Return to Origin (RTO) Confirmed",
              actor: "AI",
            },
            {
              shipmentId: conversation.shipmentId,
              awb: conversation.awb,
              eventType: TimelineEventType.FINAL_OUTCOME,
              title: "Final Outcome: RTO_CONFIRMED",
              actor: "SYSTEM",
            },
          ],
        });

        newConvStatus = ConversationStatus.RTO_CONFIRMED;
        newNdrStatus = NDRStatus.RTO_CONFIRMED;
        finalReply = `${decision.reply_draft} Your return (RTO) request has been confirmed.`;
      } catch (err) {
        await handleTmsWriteFailure(conversation.shipmentId, conversation.awb, TMSOperationType.RTO, idempotencyKey, err);
        finalReply = "We could not complete the RTO request right now. Our operations team will assist shortly.";
        newConvStatus = ConversationStatus.ESCALATED;
        newNdrStatus = NDRStatus.ESCALATED;
        humanTakeover = true;
      }
    }
  } else if (decision.action === "ESCALATE_TO_OPS") {
    newConvStatus = ConversationStatus.ESCALATED;
    newNdrStatus = NDRStatus.ESCALATED;
    humanTakeover = true;

    await prisma.conversationOutcome.upsert({
      where: { conversationId: conversation.id },
      update: { actionType: "ESCALATE", escalated: true, language: detectedLang },
      create: {
        conversationId: conversation.id,
        actionType: "ESCALATE",
        reasonCode: toPrismaReasonCode(reasonCode),
        language: detectedLang,
        escalated: true,
      },
    });

    await prisma.shipmentTimeline.create({
      data: {
        shipmentId: conversation.shipmentId,
        awb: conversation.awb,
        eventType: TimelineEventType.HUMAN_TAKEOVER,
        title: "Escalated to Operations Team",
        actor: "AI",
      },
    });
  } else {
    // ASK_CLARIFICATION | REDIRECT_OFF_TOPIC | HANDLE_ABUSE
    if (reasonCode === "CUSTOMER_REFUSED") {
      refusalClarified = true;
    }
    await prisma.shipmentTimeline.create({
      data: {
        shipmentId: conversation.shipmentId,
        awb: conversation.awb,
        eventType: TimelineEventType.AI_ACTION,
        title: `AI Action: ${decision.action}`,
        actor: "AI",
      },
    });
  }

  const sanitizedReply = sanitizeAgentReply(finalReply, paymentLinkReturned);

  await prisma.$transaction([
    prisma.message.create({
      data: {
        conversationId: conversation.id,
        sender: MessageSender.AI,
        content: sanitizedReply,
        maskedContent: maskPIIForAI(sanitizedReply),
        language: detectedLang,
        metadataJson: { action: decision.action },
      },
    }),
    prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        language: detectedLang,
        status: newConvStatus,
        refusalClarified,
        humanTakeover,
        lastCustomerMsgAt: new Date(),
        lastAgentMsgAt: new Date(),
      },
    }),
    ...(conversation.ndrId
      ? [
          prisma.nDR.update({
            where: { id: conversation.ndrId },
            data: {
              status: newNdrStatus,
              ...(newNdrStatus === NDRStatus.RESCUED || newNdrStatus === NDRStatus.RTO_CONFIRMED
                ? { resolvedAt: new Date() }
                : {}),
            },
          }),
        ]
      : []),
  ]);

  return {
    messages: [{ text: sanitizedReply }],
    action: decision.action,
  };
}

export async function sendSingleReminder(conversationId: string): Promise<{
  sent: boolean;
  escalated: boolean;
  text?: string;
}> {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { customer: true },
  });
  if (!conv) throw new Error("Conversation not found");
  if (conv.status === ConversationStatus.OPTED_OUT || conv.humanTakeover) {
    return { sent: false, escalated: false };
  }

  // Only send ONE reminder
  if (conv.reminderCount >= 1) {
    await prisma.$transaction([
      prisma.conversation.update({
        where: { id: conv.id },
        data: { status: ConversationStatus.ESCALATED, humanTakeover: true },
      }),
      ...(conv.ndrId
        ? [
            prisma.nDR.update({
              where: { id: conv.ndrId },
              data: { status: NDRStatus.ESCALATED },
            }),
          ]
        : []),
      prisma.shipmentTimeline.create({
        data: {
          shipmentId: conv.shipmentId,
          awb: conv.awb,
          eventType: TimelineEventType.HUMAN_TAKEOVER,
          title: "Escalated: No Response After Single Reminder",
          actor: "SYSTEM",
        },
      }),
    ]);
    return { sent: false, escalated: true };
  }

  const reminderText =
    "Gentle reminder from Dellivery: Please reply with your preferred delivery details so we can reschedule your order, or reply STOP to opt out.";

  await prisma.$transaction([
    prisma.message.create({
      data: {
        conversationId: conv.id,
        sender: MessageSender.AI,
        content: reminderText,
        maskedContent: reminderText,
        language: conv.language,
      },
    }),
    prisma.conversation.update({
      where: { id: conv.id },
      data: {
        reminderCount: 1,
        status: ConversationStatus.REMINDER_SENT,
        lastAgentMsgAt: new Date(),
      },
    }),
    prisma.shipmentTimeline.create({
      data: {
        shipmentId: conv.shipmentId,
        awb: conv.awb,
        eventType: TimelineEventType.REMINDER_SENT,
        title: "Single Reminder Sent",
        actor: "AI",
      },
    }),
  ]);

  return { sent: true, escalated: false, text: reminderText };
}

async function handleTmsWriteFailure(
  shipmentId: string,
  awb: string,
  operationType: TMSOperationType,
  idempotencyKey: string,
  err: unknown
) {
  const tmsErr = err instanceof TMSApiError ? err : null;
  await prisma.tMSOperation.upsert({
    where: { idempotencyKey },
    update: {
      status: tmsErr?.isTimeout ? TMSOperationStatus.UNCERTAIN_TIMEOUT : TMSOperationStatus.FAILED,
      responseStatus: tmsErr?.status,
      errorMessage: (err as Error).message,
    },
    create: {
      shipmentId,
      awb,
      operationType,
      idempotencyKey,
      requestPayload: {},
      status: tmsErr?.isTimeout ? TMSOperationStatus.UNCERTAIN_TIMEOUT : TMSOperationStatus.FAILED,
      responseStatus: tmsErr?.status,
      errorMessage: (err as Error).message,
    },
  });
}
