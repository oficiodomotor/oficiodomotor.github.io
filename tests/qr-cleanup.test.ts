import { describe, expect, it } from "vitest";
import { decideQrFailureAction } from "../supabase/functions/_shared/qr-cleanup";

describe("recuperação de QR Pix após falha", () => {
  it("cancela apenas o registro local quando a criação do QR nem começou", () => {
    expect(decideQrFailureAction({
      creationAttempted: false,
      qrId: null,
      lookupSucceeded: true,
      persistedQrId: null,
    })).toBe("cancel-local");
  });

  it("preserva o pagamento quando a criação foi tentada, mas o Asaas não retornou ID", () => {
    expect(decideQrFailureAction({
      creationAttempted: true,
      qrId: null,
      lookupSucceeded: true,
      persistedQrId: null,
    })).toBe("preserve-pending");
  });

  it("preserva o QR quando a consulta ao banco falha, evitando excluir um QR já vinculado", () => {
    expect(decideQrFailureAction({
      creationAttempted: true,
      qrId: "qr-123",
      lookupSucceeded: false,
      persistedQrId: null,
    })).toBe("preserve-pending");
  });

  it("preserva o QR que já foi persistido, mesmo quando a resposta anterior falhou", () => {
    expect(decideQrFailureAction({
      creationAttempted: true,
      qrId: "qr-123",
      lookupSucceeded: true,
      persistedQrId: "qr-123",
    })).toBe("preserve-pending");
  });

  it("solicita exclusão apenas quando o QR conhecido não está vinculado ao pagamento local", () => {
    expect(decideQrFailureAction({
      creationAttempted: true,
      qrId: "qr-123",
      lookupSucceeded: true,
      persistedQrId: null,
    })).toBe("delete-orphan");
  });

  it("limpa um QR novo sem alterar um registro que já esteja vinculado a outro QR", () => {
    expect(decideQrFailureAction({
      creationAttempted: true,
      qrId: "qr-novo",
      lookupSucceeded: true,
      persistedQrId: "qr-existente",
    })).toBe("delete-orphan");
  });
  it("detecta somente pagamento PIX recebido vinculado ao QR exato", async () => {
    const { classifyReceivedPixPayments } = await import("../supabase/functions/_shared/qr-cleanup");
    expect(classifyReceivedPixPayments([
      { status: "RECEIVED", billingType: "PIX", pixQrCodeId: "qr-123" },
    ], "qr-123")).toBe(true);
    expect(classifyReceivedPixPayments([
      { status: "PENDING", billingType: "PIX", pixQrCodeId: "qr-123" },
    ], "qr-123")).toBe(false);
    expect(classifyReceivedPixPayments([
      { status: "CONFIRMED", billingType: "PIX", pixQrCodeId: "qr-123" },
    ], "qr-123")).toBe(true);
    expect(classifyReceivedPixPayments([
      { status: "RECEIVED", billingType: "PIX", pixQrCodeId: "qr-outro" },
    ], "qr-123")).toBe(false);
  });

  it("trata resposta inválida da API como estado desconhecido", async () => {
    const { classifyReceivedPixPayments } = await import("../supabase/functions/_shared/qr-cleanup");
    expect(classifyReceivedPixPayments(null, "qr-123")).toBe(null);
  });

});
