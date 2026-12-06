// Datos estructurados schema.org/Event (resultados enriquecidos de eventos en Google) de las páginas de evento:
// los propios (src/components/EventMetaTags.astro) y los externos de /panoramas (src/pages/panoramas/evento/[slug].astro).
//
// Search Console marca como problemas no críticos la falta de endDate, image y, dentro de offers, price y availability.
// Este módulo arma esos campos con lo que se sabe del evento. Nunca inventa un precio: si no se conoce, la oferta va
// sin price (el aviso de Search Console se resuelve completando el precio del evento, no aquí).
import { toZonedISOString, zonedDateTimeToDate } from "../utils/dateHelpers.js";

export const AVAILABILITY = {
  inStock: "https://schema.org/InStock",
  soldOut: "https://schema.org/SoldOut",
  preOrder: "https://schema.org/PreOrder",
} as const;

/** Duración supuesta de una función sin hora de término: la misma de la página del evento (src/lib/eventPage.ts). */
const DEFAULT_DURATION_MS = 3 * 60 * 60 * 1000;

const isoOrNull = (value: unknown): string | null => {
  if (!value) return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// ---------------------------------------------------------------------------
// Eventos propios
// ---------------------------------------------------------------------------

type OwnTicket = {
  ticket_name?: string | null;
  price?: number | null;
  final_price?: number | null;
  event_date_id?: unknown;
  init_date?: string | null;
};
type UnavailableTicket = OwnTicket & { reason?: string; sales_start?: string | null };

/**
 * Ofertas de UNA función de un evento propio (event = eventData de src/lib/eventPage.ts), solo con las entradas que
 * valen para esa función (event_date_id = la función o null = cualquiera). price es lo que paga el comprador por
 * entrada (final_price: con el cargo por servicio, como pide Google).
 * - Entradas a la venta → InStock (validFrom = inicio de su venta, si tiene).
 * - Si no hay: las que abren más adelante → PreOrder (validFrom = cuándo abren).
 * - Si tampoco: las agotadas → SoldOut, con su precio.
 * - Sin entradas para la función (venta cerrada o función pasada): null.
 */
export function ownEventOffers(event: any, functionId: unknown, url: string): Record<string, unknown>[] | null {
  const forFunction = (t: OwnTicket) =>
    functionId === null || functionId === undefined || t.event_date_id === null || t.event_date_id === undefined || String(t.event_date_id) === String(functionId);
  const offer = (t: OwnTicket, availability: string, validFrom?: string | null) => {
    const from = isoOrNull(validFrom);
    return {
      "@type": "Offer",
      name: t.ticket_name || "Entrada general",
      price: Number(t.final_price ?? t.price) || 0,
      priceCurrency: "CLP",
      availability,
      url,
      ...(from ? { validFrom: from } : {}),
    };
  };

  const onSale: OwnTicket[] = (Array.isArray(event?.tickets) ? event.tickets : []).filter(forFunction);
  if (onSale.length) return onSale.map((t) => offer(t, AVAILABILITY.inStock, t.init_date));

  const unavailable: UnavailableTicket[] = (Array.isArray(event?.unavailable_tickets) ? event.unavailable_tickets : []).filter(forFunction);
  const upcoming = unavailable.filter((t) => t.reason === "upcoming");
  if (upcoming.length) return upcoming.map((t) => offer(t, AVAILABILITY.preOrder, t.sales_start));
  const soldOut = unavailable.filter((t) => t.reason === "sold_out");
  if (soldOut.length) return soldOut.map((t) => offer(t, AVAILABILITY.soldOut));
  return null;
}

// ---------------------------------------------------------------------------
// Eventos externos (/panoramas)
// ---------------------------------------------------------------------------

type PanoramaDateLike = {
  date: string;
  end_date: string | null;
  start_time: string | null;
  venue: string | null;
  commune: string | null;
  city: string | null;
  status: string;
  is_past: boolean;
  sold_out?: boolean;
  ticket_url: string | null;
};
type PanoramaLike = {
  name: string;
  path: string;
  description: string | null;
  image_url: string | null;
  producer: string | null;
  price: { min: number | null; max: number | null; is_free: boolean };
  link: { url: string } | null;
  dates: PanoramaDateLike[];
};

/**
 * Inicio y término de una función externa, que solo trae día, hora de inicio y (si dura varios días) el último día.
 * - Sin hora: solo fechas (Google acepta fechas sin hora; antes se publicaba 00:00, una hora falsa).
 * - Varios días: termina el último día (sin hora, no se conoce).
 * - Un día con hora: termina DEFAULT_DURATION_MS después, la misma regla de los eventos propios.
 */
export function panoramaEventDates(d: Pick<PanoramaDateLike, "date" | "end_date" | "start_time">): { startDate: string; endDate: string } {
  const multiDay = Boolean(d.end_date && d.end_date > d.date);
  const lastDay = multiDay ? d.end_date! : d.date;
  const start = d.start_time ? zonedDateTimeToDate(d.date, d.start_time) : null;
  if (!start) return { startDate: d.date, endDate: lastDay };
  return {
    startDate: toZonedISOString(start)!,
    endDate: multiDay ? lastDay : toZonedISOString(new Date(start.getTime() + DEFAULT_DURATION_MS))!,
  };
}

const PANORAMA_EVENT_STATUS: Record<string, string> = {
  scheduled: "https://schema.org/EventScheduled",
  postponed: "https://schema.org/EventPostponed",
  cancelled: "https://schema.org/EventCancelled",
  completed: "https://schema.org/EventScheduled",
};

/**
 * Un Event por función próxima (máx. `limit`) de un panorama.
 * - image: el afiche o, sin afiche, `fallbackImage` (la tarjeta de Panoramas, que Google acepta como logo del evento).
 * - offers: el link a las entradas, con availability (SoldOut si la función se registró agotada; si no, InStock) y price
 *   cuando se conoce (0 si es gratis; si no, el mínimo o, a falta de él, el máximo). Una función cancelada no lleva oferta.
 */
export function panoramaEventsJsonLd(
  p: PanoramaLike,
  opts: { pageUrl: string; fallbackImage: string; description: string; limit?: number }
): Record<string, unknown>[] {
  const price = p.price.is_free ? 0 : p.price.min ?? p.price.max;
  return p.dates
    .filter((d) => !d.is_past)
    .slice(0, opts.limit ?? 10)
    .map((d) => ({
      "@context": "https://schema.org",
      "@type": "Event",
      name: p.name,
      description: p.description || opts.description,
      url: opts.pageUrl,
      ...panoramaEventDates(d),
      eventStatus: PANORAMA_EVENT_STATUS[d.status] || PANORAMA_EVENT_STATUS.scheduled,
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: {
        "@type": "Place",
        name: d.venue || d.city || "Chile",
        address: {
          "@type": "PostalAddress",
          ...(d.commune ? { addressLocality: d.commune } : d.city ? { addressLocality: d.city } : {}),
          addressCountry: "CL",
        },
      },
      image: [p.image_url || opts.fallbackImage],
      ...(p.producer ? { organizer: { "@type": "Organization", name: p.producer } } : {}),
      ...(d.status !== "cancelled"
        ? {
            offers: {
              "@type": "Offer",
              url: d.ticket_url || p.link?.url || opts.pageUrl,
              priceCurrency: "CLP",
              ...(price !== null && price !== undefined ? { price } : {}),
              availability: d.sold_out ? AVAILABILITY.soldOut : AVAILABILITY.inStock,
            },
          }
        : {}),
    }));
}
