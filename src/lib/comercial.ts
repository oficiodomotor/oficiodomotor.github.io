export const WHATSAPP_COMERCIAL = '5579981412698'

export function linkWhatsAppComercial(mensagem: string): string {
  return `https://wa.me/${WHATSAPP_COMERCIAL}?text=${encodeURIComponent(mensagem)}`
}
