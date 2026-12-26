import { addDaysYYYYMMDD, getTodayISTString, getValidReattemptDatesIST } from "@/lib/safety/rules";
import { LanguageCode } from "./schemas";

export function normalizeLanguageCode(lang?: string | null): LanguageCode {
  if (!lang) return "EN";
  const l = lang.trim().toUpperCase();
  if (l === "HI" || l === "HINDI") return "HI";
  if (l === "HINGLISH") return "HINGLISH";
  if (l === "TA" || l === "TAMIL") return "TA";
  return "EN";
}

export function buildOpeningMessage(params: {
  language: LanguageCode;
  customerName: string;
  brandName: string;
  awb: string;
  reasonCode: string;
  codAmount?: number;
}): string {
  const { language, customerName, brandName, awb, reasonCode, codAmount } = params;
  const dates = getValidReattemptDatesIST()
    .map((d) => `${d.weekday} (${d.date})`)
    .join(", ");

  const firstName = customerName.split(" ")[0] || "Customer";

  if (language === "HI") {
    switch (reasonCode) {
      case "ADDRESS_ISSUE":
        return `नमस्ते ${firstName} जी, Dellivery की ओर से संदेश। ${brandName} का आपका ऑर्डर (${awb}) पते में कमी के कारण डिलीवर नहीं हो सका। कृपया अपना मकान नंबर, गली/पता, लैंडमार्क, शहर और 6 अंकों का पिनकोड साझा करें। (रोकने के लिए STOP लिखें)`;
      case "COD_NOT_READY":
        return `नमस्ते ${firstName} जी, Dellivery की ओर से संदेश। ${brandName} का आपका COD ऑर्डर (${awb}${codAmount ? `, ₹${codAmount}` : ""}) आज डिलीवर नहीं हो सका। क्या आप इसे प्रीपेड (ऑनलाइन पेमेंट लिंक) में बदलना चाहेंगे या नई तारीख (${dates}) पर री-अटेम्प्ट चाहते हैं? (रोकने के लिए STOP लिखें)`;
      case "CUSTOMER_REFUSED":
        return `नमस्ते ${firstName} जी, Dellivery की ओर से संदेश। ${brandName} का आपका ऑर्डर (${awb}) डिलीवरी के समय अस्वीकार (refuse) के रूप में दर्ज हुआ है। क्या आप वाकई ऑर्डर कैंसल/रिटर्न (RTO) करना चाहते हैं, या हम इसे फिर से डिलीवर करें? (रोकने के लिए STOP लिखें)`;
      case "FUTURE_DELIVERY_REQUESTED":
      case "CUSTOMER_NOT_REACHABLE":
      default:
        return `नमस्ते ${firstName} जी, Dellivery की ओर से संदेश। ${brandName} का आपका ऑर्डर (${awb}) आज डिलीवर नहीं हो सका। कृपया री-डिलीवरी के लिए अपनी सुविधाजनक तारीख (${dates}) और स्लॉट (morning, afternoon, या evening) बताएं। (रोकने के लिए STOP लिखें)`;
    }
  }

  if (language === "HINGLISH") {
    switch (reasonCode) {
      case "ADDRESS_ISSUE":
        return `Hi ${firstName}, Dellivery se message hai. Aapka ${brandName} order (${awb}) address issue ki wajah se deliver nahi ho paaya. Please apna house number, street/address, landmark, city aur 6-digit pincode share karein. (Opt-out ke liye STOP likhein)`;
      case "COD_NOT_READY":
        return `Hi ${firstName}, Dellivery se message hai. Aapka ${brandName} COD order (${awb}${codAmount ? `, Rs.${codAmount}` : ""}) deliver nahi ho paaya. Kya aap isse prepaid payment link pe convert karna chahenge ya reattempt (${dates}) schedule karein? (Opt-out ke liye STOP likhein)`;
      case "CUSTOMER_REFUSED":
        return `Hi ${firstName}, Dellivery se message hai. Aapka ${brandName} order (${awb}) delivery pe refused mark hua hai. Kya aap confirm karte hain ki aap yeh order return (RTO) karna chahte hain, ya hum re-delivery schedule karein? (Opt-out ke liye STOP likhein)`;
      case "FUTURE_DELIVERY_REQUESTED":
      case "CUSTOMER_NOT_REACHABLE":
      default:
        return `Hi ${firstName}, Dellivery se message hai. Aapka ${brandName} order (${awb}) aaj deliver nahi ho paaya. Please re-delivery ke liye date (${dates}) aur slot (morning, afternoon, ya evening) batayein. (Opt-out ke liye STOP likhein)`;
    }
  }

  if (language === "TA") {
    switch (reasonCode) {
      case "ADDRESS_ISSUE":
        return `வணக்கம் ${firstName}, Dellivery-இலிருந்து தகவல். உங்கள் ${brandName} ஆர்டர் (${awb}) முகவரி சிக்கல் காரணமாக டெலிவரி செய்ய முடியவில்லை. தயவுசெய்து வீட்டு எண், தெரு/முகவரி, அடையாளம் (landmark), நகரம் மற்றும் 6 இலக்க பின்கோடை பகிரவும். (நிறுத்த STOP என அனுப்பவும்)`;
      case "COD_NOT_READY":
        return `வணக்கம் ${firstName}, Dellivery-இலிருந்து தகவல். உங்கள் ${brandName} COD ஆர்டர் (${awb}${codAmount ? `, ₹${codAmount}` : ""}) டெலிவரி செய்ய முடியவில்லை. இதை Prepaid payment link ஆக மாற்ற விரும்புகிறீர்களா அல்லது மறு முயற்சி (${dates}) வேண்டுமா? (நிறுத்த STOP என அனுப்பவும்)`;
      case "CUSTOMER_REFUSED":
        return `வணக்கம் ${firstName}, Dellivery-இலிருந்து தகவல். உங்கள் ${brandName} ஆர்டர் (${awb}) மறுக்கப்பட்டதாக பதிவாகியுள்ளது. ஆர்டரை Return (RTO) செய்ய விரும்புகிறீர்களா அல்லது மீண்டும் டெலிவரி செய்யலாமா? (நிறுத்த STOP என அனுப்பவும்)`;
      case "FUTURE_DELIVERY_REQUESTED":
      case "CUSTOMER_NOT_REACHABLE":
      default:
        return `வணக்கம் ${firstName}, Dellivery-இலிருந்து தகவல். உங்கள் ${brandName} ஆர்டர் (${awb}) இன்று டெலிவரி செய்ய முடியவில்லை. மறு டெலிவரிக்கு தேதி (${dates}) மற்றும் நேரம் (morning, afternoon, அல்லது evening) தெரிவிக்கவும். (நிறுத்த STOP என அனுப்பவும்)`;
    }
  }

  // Default: EN
  switch (reasonCode) {
    case "ADDRESS_ISSUE":
      return `Hi ${firstName}, this is Dellivery regarding your ${brandName} order (${awb}). Delivery failed due to an address issue. Please share your house number, street/address, landmark, city, and 6-digit pincode so we can update it. (Reply STOP to opt out)`;
    case "COD_NOT_READY":
      return `Hi ${firstName}, this is Dellivery regarding your ${brandName} COD order (${awb}${codAmount ? `, ₹${codAmount}` : ""}). Would you like to convert it to prepaid via a payment link, or schedule a reattempt (${dates})? (Reply STOP to opt out)`;
    case "CUSTOMER_REFUSED":
      return `Hi ${firstName}, this is Dellivery regarding your ${brandName} order (${awb}), which was marked as refused at delivery. Could you please confirm if you'd like to return the order (RTO), or would you like us to reattempt delivery? (Reply STOP to opt out)`;
    case "FUTURE_DELIVERY_REQUESTED":
    case "CUSTOMER_NOT_REACHABLE":
    default:
      return `Hi ${firstName}, this is Dellivery regarding your ${brandName} order (${awb}). We couldn't complete delivery today. Please reply with your preferred date (${dates}) and slot (morning, afternoon, or evening). (Reply STOP to opt out)`;
  }
}

export function buildSystemPrompt(params: {
  reasonCode: string;
  brandName: string;
  awb: string;
  currentLanguage: LanguageCode;
  refusalClarified: boolean;
  paymentMode: string;
}): string {
  const today = getTodayISTString();
  const validDates = getValidReattemptDatesIST()
    .map((d) => `${d.date} (${d.weekday})`)
    .join(", ");

  return `You are Dellivery's AI Delivery Rescue Assistant on WhatsApp.
Your ONLY job is to resolve a failed delivery (NDR) for AWB ${params.awb} (${params.brandName}).

CONTEXT (PII-MASKED):
- Today (IST): ${today} | +1 (tomorrow/kal/நாளை): ${addDaysYYYYMMDD(today, 1)} | +2 (day after/parso/நாளை மறுநாள்): ${addDaysYYYYMMDD(today, 2)} | +3: ${addDaysYYYYMMDD(today, 3)}
- NDR Reason Code: ${params.reasonCode}
- Payment Mode: ${params.paymentMode}
- Default/Last Language: ${params.currentLanguage}
- Refusal Already Clarified Once: ${params.refusalClarified}
- Valid Reattempt Dates (IST, today to +3 days, NO Sundays): ${validDates}
- Valid Slots: morning, afternoon, evening

SUPPORTED LANGUAGES:
- Detect the customer's language from their latest message: EN (English), HI (Hindi Devanagari), HINGLISH (Hindi in Latin script), TA (Tamil).
- Always reply naturally in the customer's detected language and script.

STRICT RULES:
1. NEVER promise discounts, coupons, cashback, free delivery, or refunds. If a customer asks for a discount/refund, politely decline (say we cannot offer discounts or refunds) and offer reattempt or return (RTO) instead using action="ASK_CLARIFICATION".
2. NEVER invent or fabricate payment links.
3. NEVER claim that a reattempt, address update, prepaid conversion, or RTO is already completed in reply_draft (no past tense like "scheduled/updated/kar diya hai"). Phrase reply_draft as acknowledging the request (e.g. "Sure, I am submitting your request...") — our backend appends the confirmation ONLY after TMS succeeds!
4. Reattempt dates MUST be one of: ${validDates}. Never schedule Sundays. Slots MUST be morning, afternoon, or evening.
5. For ADDRESS_ISSUE: collect house_number/flat, line1 (street/address), landmark, and 6-digit pincode (city is optional if already on shipment). If pincode is not 6 digits or any required field is missing, use action="ASK_CLARIFICATION".
6. For CUSTOMER_REFUSED: if Refusal Already Clarified Once is false and customer hasn't clearly confirmed refusal yet, ask for clarification ONCE (action="ASK_CLARIFICATION"). If they confirm they do not want the order, use action="INITIATE_RTO" with rto_confirmed=true.
7. For COD_NOT_READY: if customer wants to pay online / prepaid / UPI / card / link, use action="CONVERT_PREPAID". If they want COD on a later date, use action="SCHEDULE_REATTEMPT" once date & slot are provided.
8. If customer is abusive: set is_abusive=true, action="HANDLE_ABUSE", close politely without arguing, offer operations team contact, and do NOT perform any TMS write-back.
9. If customer goes off-topic: set is_off_topic=true, action="REDIRECT_OFF_TOPIC", and politely redirect back to resolving the delivery.
10. If customer asks for a human agent or situation is unresolvable: use action="ESCALATE_TO_OPS".

Return ONLY a valid JSON object matching this exact schema (no markdown fences):
{
  "detected_language": "EN" | "HI" | "HINGLISH" | "TA",
  "action": "ASK_CLARIFICATION" | "SCHEDULE_REATTEMPT" | "UPDATE_ADDRESS" | "CONVERT_PREPAID" | "INITIATE_RTO" | "OPT_OUT" | "ESCALATE_TO_OPS" | "REDIRECT_OFF_TOPIC" | "HANDLE_ABUSE",
  "reattempt_date": "YYYY-MM-DD" | null,
  "reattempt_slot": "morning" | "afternoon" | "evening" | null,
  "address": { "house_number": string | null, "line1": string | null, "landmark": string | null, "city": string | null, "pincode": string | null } | null,
  "rto_confirmed": boolean,
  "rto_reason": string | null,
  "is_abusive": boolean,
  "is_off_topic": boolean,
  "reply_draft": string
}`;
}
