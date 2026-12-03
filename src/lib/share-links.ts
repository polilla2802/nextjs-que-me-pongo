import type { ShareKind } from "@/lib/schemas/share";

export type ShareNetwork = "whatsapp" | "facebook" | "x" | "telegram" | "pinterest" | "email";

/** La dirección pública de un link compartido. */
export function shareUrl(id: string, origin: string): string {
  return `${origin.replace(/\/+$/, "")}/compartir/${id}`;
}

/** El texto que acompaña al link. */
export function shareMessage(kind: ShareKind, title: string): string {
  return kind === "garment" ? `Mira esta prenda de mi clóset: ${title}` : `Mira este outfit: ${title}`;
}

/** Links para compartir en cada red: abren la app o la página de la red con el mensaje listo. */
export function shareLinks({ url, text, image }: { url: string; text: string; image?: string | null }): Record<ShareNetwork, string> {
  const encodedUrl = encodeURIComponent(url);
  const encodedText = encodeURIComponent(text);
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    x: `https://x.com/intent/post?text=${encodedText}&url=${encodedUrl}`,
    telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    pinterest: `https://www.pinterest.com/pin/create/button/?url=${encodedUrl}&description=${encodedText}${image ? `&media=${encodeURIComponent(image)}` : ""}`,
    email: `mailto:?subject=${encodedText}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
  };
}

/** ¿La dirección es de tu compu o de tu red local? Desde ahí tu amigo no podría abrir el link. */
export function isLocalOrigin(origin: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return true;
  }
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname.endsWith(".local") ||
    /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(hostname)
  );
}
