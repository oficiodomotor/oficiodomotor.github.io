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
