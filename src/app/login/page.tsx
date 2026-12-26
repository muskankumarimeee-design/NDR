"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, ArrowRight } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";

export default function LoginPage() {
  const router = useRouter();
  const [operatorEmail, setOperatorEmail] = useState("ops@dellivery.in");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (typeof window !== "undefined") {
      localStorage.setItem("dellivery_operator", operatorEmail.trim() || "Ops Specialist");
    }
    router.push("/");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-lg font-bold text-white">
            D
          </div>
          <CardTitle className="text-lg">Dellivery AI — NDR Rescue</CardTitle>
          <p className="text-xs text-slate-500">
            Operations Console Sign In
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Operator Email or ID
              </label>
              <input
                type="text"
                required
                value={operatorEmail}
                onChange={(e) => setOperatorEmail(e.target.value)}
                placeholder="ops@dellivery.in"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </div>

            <Button type="submit" variant="primary" className="w-full">
              Enter Operations Console
              <ArrowRight className="h-4 w-4" />
            </Button>

            <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>PII Guard &amp; TMS Idempotency Active</span>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
