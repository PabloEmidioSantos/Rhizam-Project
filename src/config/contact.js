export function normalizeWhatsAppNumber(value) {
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  return /^\d{8,15}$/.test(digits) ? digits : "";
}

export function getWhatsAppUrl(value) {
  const number = normalizeWhatsAppNumber(value);
  return number ? `https://wa.me/${number}` : null;
}

export const whatsAppNumber = normalizeWhatsAppNumber(import.meta.env?.VITE_WHATSAPP_NUMBER);
export const whatsAppUrl = getWhatsAppUrl(whatsAppNumber);
