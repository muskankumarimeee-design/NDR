"use client";

import { useState } from "react";
import { Bell, Bot, Send, UserCheck, UserCog } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, StatusBadge } from "@/components/ui/primitives";
import { formatISTDate } from "@/lib/utils";

export interface ConversationDetail {
  id: string;
  awb: string;
  language: string;
  status: string;
  humanTakeover: boolean;
  assignedOperator: string | null;
  reminderCount: number;
  customer: {
    name: string;
    phoneMasked: string;
  };
  shipment: {
    brandName: string;
    paymentMode: string;
    codAmount: number;
    pincode: string | null;
  };
  ndr: {
    reasonCode: string;
    status: string;
  } | null;
  outcome: {
    actionType: string;
    reattemptDate: string | null;
    reattemptSlot: string | null;
    updatedLine1: string | null;
    updatedPincode: string | null;
    pincodeServiceable: boolean | null;
    prepaidPaymentLink: string | null;
    rtoReason: string | null;
    optedOut: boolean;
  } | null;
  messages: Array<{
    id: string;
    sender: "CUSTOMER" | "AI" | "OPERATOR" | "SYSTEM";
    content: string;
    createdAt: string;
  }>;
}

export function WhatsAppChatPanel({
  conversation,
  onRefresh,
}: {
  conversation: ConversationDetail | null;
  onRefresh: () => Promise<void>;
}) {
  const [replyText, setReplyText] = useState("");
  const [senderMode, setSenderMode] = useState<"customer_reply" | "operator_reply">("customer_reply");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!conversation) {
    return (
      <Card>
        <CardContent className="flex h-96 items-center justify-center text-sm text-slate-500">
          Select a conversation from the NDR Queue to inspect messages, AI status, or take over.
        </CardContent>
      </Card>
    );
  }

  async function handleSend() {
    if (!replyText.trim() || !conversation) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: conversation.humanTakeover ? "operator_reply" : senderMode,
          text: replyText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to send message");
      setReplyText("");
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function handleToggleTakeover() {
    if (!conversation) return;
    setSending(true);
    try {
      await fetch(`/api/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "toggle_takeover",
          humanTakeover: !conversation.humanTakeover,
        }),
      });
      await onRefresh();
    } finally {
      setSending(false);
    }
  }

  async function handleReminder() {
    if (!conversation) return;
    setSending(true);
    try {
      await fetch(`/api/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "send_reminder" }),
      });
      await onRefresh();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      {/* WhatsApp-style Chat Window */}
      <Card className="flex flex-col lg:col-span-2">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 bg-[#075E54] text-white rounded-t-xl border-b-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">{conversation.customer.name}</span>
              <span className="text-xs text-emerald-100">{conversation.customer.phoneMasked}</span>
            </div>
            <div className="mt-0.5 text-xs text-emerald-100">
              AWB: {conversation.awb} · {conversation.shipment.brandName} · Lang: {conversation.language}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={sending || conversation.reminderCount >= 1 || conversation.status === "OPTED_OUT"}
              onClick={handleReminder}
              className="border-emerald-300/40 bg-emerald-800/40 text-white hover:bg-emerald-800"
            >
              <Bell className="h-3 w-3" />
              {conversation.reminderCount >= 1 ? "Reminder Sent" : "Send Reminder"}
            </Button>
            <Button
              size="sm"
              variant={conversation.humanTakeover ? "danger" : "secondary"}
              disabled={sending}
              onClick={handleToggleTakeover}
            >
              <UserCog className="h-3 w-3" />
              {conversation.humanTakeover ? "Resume AI" : "Human Takeover"}
            </Button>
          </div>
        </CardHeader>

        {/* Chat Messages */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#ECE5DD] p-4 min-h-[380px] max-h-[480px]">
          {conversation.messages.map((msg) => {
            const isCustomer = msg.sender === "CUSTOMER";
            return (
              <div
                key={msg.id}
                className={`flex ${isCustomer ? "justify-start" : "justify-end"}`}
              >
                <div
                  className={`max-w-[78%] rounded-xl px-3.5 py-2 text-xs shadow-xs ${
                    isCustomer
                      ? "bg-white text-slate-900"
                      : msg.sender === "OPERATOR"
                        ? "bg-amber-100 text-slate-900 border border-amber-300"
                        : "bg-[#DCF8C6] text-slate-900"
                  }`}
                >
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                    {isCustomer ? (
                      <>
                        <UserCheck className="h-3 w-3" /> Customer
                      </>
                    ) : msg.sender === "OPERATOR" ? (
                      <>
                        <UserCog className="h-3 w-3 text-amber-700" /> Ops Specialist
                      </>
                    ) : (
                      <>
                        <Bot className="h-3 w-3 text-emerald-700" /> Dellivery AI
                      </>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  <div className="mt-1 text-right text-[10px] text-slate-400">
                    {formatISTDate(msg.createdAt)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Composer */}
        <div className="border-t border-slate-200 bg-white p-3 rounded-b-xl">
          {error && (
            <div className="mb-2 rounded bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
              {error}
            </div>
          )}
          <div className="mb-2 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Send as:</span>
              {!conversation.humanTakeover && (
                <button
                  type="button"
                  onClick={() => setSenderMode("customer_reply")}
                  className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                    senderMode === "customer_reply"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  Customer (Simulate)
                </button>
              )}
              <button
                type="button"
                onClick={() => setSenderMode("operator_reply")}
                className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                  conversation.humanTakeover || senderMode === "operator_reply"
                    ? "bg-amber-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                Manual Operator Reply
              </button>
            </div>
            <StatusBadge status={conversation.status} />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              disabled={sending || conversation.status === "OPTED_OUT"}
              placeholder={
                conversation.status === "OPTED_OUT"
                  ? "Customer opted out (STOP). Automated & outbound replies blocked."
                  : conversation.humanTakeover || senderMode === "operator_reply"
                    ? "Type manual operator response..."
                    : "Simulate customer reply (English, Hindi, Hinglish, Tamil, or STOP)..."
              }
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-slate-400 focus:outline-none disabled:bg-slate-50"
            />
            <Button
              variant="secondary"
              disabled={sending || !replyText.trim() || conversation.status === "OPTED_OUT"}
              onClick={handleSend}
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? "Processing..." : "Send"}
            </Button>
          </div>
        </div>
      </Card>

      {/* Structured Outcome & AI State */}
      <Card>
        <CardHeader>
          <CardTitle>Structured Outcome & State</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">AI Status</span>
            <StatusBadge status={conversation.status} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">NDR Reason</span>
            <span className="font-medium text-slate-900">
              {conversation.ndr?.reasonCode.replace(/_/g, " ") ?? "N/A"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Payment Mode</span>
            <span className="font-medium text-slate-900">
              {conversation.shipment.paymentMode}
              {conversation.shipment.codAmount > 0 ? ` (₹${conversation.shipment.codAmount})` : ""}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Human Takeover</span>
            <span className="font-medium text-slate-900">
              {conversation.humanTakeover ? "Active" : "AI Managed"}
            </span>
          </div>

          <hr className="border-slate-100" />

          <div>
            <p className="mb-2 font-semibold text-slate-900">Captured Outcome</p>
            {conversation.outcome ? (
              <dl className="space-y-2 rounded-lg bg-slate-50 p-3">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Action</dt>
                  <dd className="font-semibold text-slate-900">{conversation.outcome.actionType}</dd>
                </div>
                {conversation.outcome.reattemptDate && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Reattempt Date</dt>
                    <dd className="font-medium text-slate-900">{conversation.outcome.reattemptDate}</dd>
                  </div>
                )}
                {conversation.outcome.reattemptSlot && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Slot</dt>
                    <dd className="font-medium text-slate-900">{conversation.outcome.reattemptSlot}</dd>
                  </div>
                )}
                {conversation.outcome.updatedPincode && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Updated Pincode</dt>
                    <dd className="font-medium text-slate-900">
                      {conversation.outcome.updatedPincode} (
                      {conversation.outcome.pincodeServiceable ? "Serviceable" : "Unserviceable"})
                    </dd>
                  </div>
                )}
                {conversation.outcome.rtoReason && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">RTO Reason</dt>
                    <dd className="font-medium text-slate-900">{conversation.outcome.rtoReason}</dd>
                  </div>
                )}
                {conversation.outcome.optedOut && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Opted Out</dt>
                    <dd className="font-semibold text-rose-700">YES (STOP)</dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-slate-400">No outcome recorded yet.</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
