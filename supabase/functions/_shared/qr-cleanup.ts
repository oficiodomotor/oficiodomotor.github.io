export type QrFailureAction = "cancel-local" | "preserve-pending" | "delete-orphan";

export function decideQrFailureAction(input: {
  creationAttempted: boolean;
  qrId: string | null;
  lookupSucceeded: boolean;
  persistedQrId: string | null;
}): QrFailureAction {
  if (!input.creationAttempted) return "cancel-local";
  if (!input.qrId || !input.lookupSucceeded) return "preserve-pending";
  if (input.persistedQrId === input.qrId) return "preserve-pending";
  return "delete-orphan";
}

export function classifyReceivedPixPayments(rows: unknown, qrId: string): boolean | null {
  if (!Array.isArray(rows)) return null;
  return rows.some((row) => {
    if (!row || typeof row !== "object") return false;
    const payment = row as {
      status?: unknown;
      billingType?: unknown;
      pixQrCodeId?: unknown;
    };
    return (payment.status === "RECEIVED" || payment.status === "CONFIRMED")
      && payment.billingType === "PIX"
      && payment.pixQrCodeId === qrId;
  });
}
