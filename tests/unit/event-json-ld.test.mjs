// Datos estructurados schema.org/Event (src/lib/eventJsonLd.ts): los campos que Search Console marcaba como faltantes
// (endDate, image y, en offers, price y availability) en los eventos propios y en los externos de /panoramas.
import { describe, expect, it } from 'vitest'

const { ownEventOffers, panoramaEventDates, panoramaEventsJsonLd, AVAILABILITY } = await import('../../src/lib/eventJsonLd.ts')
const { toPublicDate } = await import('../../src/lib/panoramas.ts')

const URL_EVENTO = 'https://aitickets.cl/eventos/fiesta'

describe('ownEventOffers (eventos propios)', () => {
  const event = {
    tickets: [
      { ticket_name: 'General', price: 10000, final_price: 11190, event_date_id: null, init_date: '2026-11-01T03:00:00.000Z' },
      { ticket_name: 'VIP viernes', price: 20000, final_price: 22380, event_date_id: 1, init_date: null },
    ],
    unavailable_tickets: [],
  }

  it('publica solo las entradas que valen para la función, con el precio final y InStock', () => {
    const viernes = ownEventOffers(event, 1, URL_EVENTO)
    expect(viernes.map((o) => o.name)).toEqual(['General', 'VIP viernes'])
    expect(viernes[0]).toMatchObject({ '@type': 'Offer', price: 11190, priceCurrency: 'CLP', availability: AVAILABILITY.inStock, url: URL_EVENTO, validFrom: '2026-11-01T03:00:00.000Z' })
    expect(viernes[1].validFrom).toBeUndefined()
    expect(ownEventOffers(event, 2, URL_EVENTO).map((o) => o.name)).toEqual(['General'])
  })

  it('sin entradas a la venta: las que abren después van como PreOrder con validFrom', () => {
    const offers = ownEventOffers(
      {
        tickets: [],
        unavailable_tickets: [
          { ticket_name: 'Preventa', price: 8000, final_price: 8952, event_date_id: null, reason: 'sold_out', sales_start: null },
          { ticket_name: 'General', price: 12000, final_price: 13428, event_date_id: null, reason: 'upcoming', sales_start: '2026-12-20T15:00:00.000Z' },
        ],
      },
      5,
      URL_EVENTO
    )
    expect(offers).toEqual([
      { '@type': 'Offer', name: 'General', price: 13428, priceCurrency: 'CLP', availability: AVAILABILITY.preOrder, url: URL_EVENTO, validFrom: '2026-12-20T15:00:00.000Z' },
    ])
  })

  it('agotado: SoldOut con su precio (antes la oferta iba sin price)', () => {
    const offers = ownEventOffers(
      { tickets: [], unavailable_tickets: [{ ticket_name: 'General', price: 5000, final_price: 5595, event_date_id: 3, reason: 'sold_out' }] },
      3,
      URL_EVENTO
    )
    expect(offers).toEqual([{ '@type': 'Offer', name: 'General', price: 5595, priceCurrency: 'CLP', availability: AVAILABILITY.soldOut, url: URL_EVENTO }])
  })

  it('entrada liberada: price 0; sin entradas para la función: null', () => {
    expect(ownEventOffers({ tickets: [{ ticket_name: 'Liberada', price: 0, final_price: 0, event_date_id: null }] }, 1, URL_EVENTO)[0].price).toBe(0)
    expect(ownEventOffers({ tickets: [], unavailable_tickets: [{ reason: 'sold_out', event_date_id: 9, price: 1000 }] }, 1, URL_EVENTO)).toBeNull()
    expect(ownEventOffers({}, null, URL_EVENTO)).toBeNull()
  })
})

describe('panoramaEventDates (funciones externas)', () => {
  it('con hora: inicio con la zona de Chile y término 3 horas después (cruza medianoche)', () => {
    expect(panoramaEventDates({ date: '2026-12-10', end_date: null, start_time: '21:30' })).toEqual({
      startDate: '2026-12-10T21:30:00-03:00',
      endDate: '2026-12-11T00:30:00-03:00',
    })
  })

  it('sin hora: solo fechas, nunca una hora 00:00 inventada', () => {
    expect(panoramaEventDates({ date: '2026-12-10', end_date: null, start_time: null })).toEqual({ startDate: '2026-12-10', endDate: '2026-12-10' })
    expect(panoramaEventDates({ date: '2026-12-10', end_date: '2026-12-10', start_time: null })).toEqual({ startDate: '2026-12-10', endDate: '2026-12-10' })
  })

  it('varios días (festival): termina el último día', () => {
    expect(panoramaEventDates({ date: '2026-12-10', end_date: '2026-12-12', start_time: null })).toEqual({ startDate: '2026-12-10', endDate: '2026-12-12' })
    expect(panoramaEventDates({ date: '2026-12-10', end_date: '2026-12-12', start_time: '14:00' })).toEqual({
      startDate: '2026-12-10T14:00:00-03:00',
      endDate: '2026-12-12',
    })
  })
})

describe('panoramaEventsJsonLd', () => {
  const fecha = (over = {}) => ({
    date: '2026-12-10',
    end_date: null,
    start_time: '21:00',
    venue: 'Teatro Caupolicán',
    commune: 'Santiago',
    city: 'Santiago',
    status: 'scheduled',
    is_past: false,
    sold_out: false,
    ticket_url: null,
    ...over,
  })
  const panorama = (over = {}) => ({
    name: 'Concierto',
    path: '/panoramas/evento/concierto-7',
    description: null,
    image_url: null,
    producer: null,
    price: { min: null, max: null, is_free: false },
    link: { url: 'https://www.puntoticket.com/concierto' },
    dates: [fecha()],
    ...over,
  })
  const opts = { pageUrl: 'https://aitickets.cl/panoramas/evento/concierto-7', fallbackImage: 'https://aitickets.cl/og/paginas/panoramas.jpg?v=1', description: 'Música en Santiago.' }

  it('trae endDate, image (afiche o tarjeta de Panoramas), url, descripción y availability', () => {
    const [ev] = panoramaEventsJsonLd(panorama(), opts)
    expect(ev).toMatchObject({
      '@type': 'Event',
      url: opts.pageUrl,
      description: 'Música en Santiago.',
      startDate: '2026-12-10T21:00:00-03:00',
      endDate: '2026-12-11T00:00:00-03:00',
      image: [opts.fallbackImage],
      offers: { '@type': 'Offer', url: 'https://www.puntoticket.com/concierto', priceCurrency: 'CLP', availability: AVAILABILITY.inStock },
    })
    expect(ev.offers.price).toBeUndefined() // nunca se inventa un precio
    expect(panoramaEventsJsonLd(panorama({ image_url: 'https://cdn.x/afiche.jpg' }), opts)[0].image).toEqual(['https://cdn.x/afiche.jpg'])
  })

  it('price: 0 si es gratis, el mínimo o, sin mínimo, el máximo', () => {
    const price = (p) => panoramaEventsJsonLd(panorama({ price: p }), opts)[0].offers.price
    expect(price({ min: null, max: null, is_free: true })).toBe(0)
    expect(price({ min: 15000, max: 30000, is_free: false })).toBe(15000)
    expect(price({ min: null, max: 25000, is_free: false })).toBe(25000)
  })

  it('función agotada → SoldOut; cancelada → sin oferta; pasadas fuera; link de la función primero', () => {
    const out = panoramaEventsJsonLd(
      panorama({
        dates: [
          fecha({ date: '2026-11-01', is_past: true }),
          fecha({ sold_out: true, ticket_url: 'https://www.puntoticket.com/concierto/10-dic' }),
          fecha({ date: '2026-12-11', status: 'cancelled' }),
        ],
      }),
      opts
    )
    expect(out).toHaveLength(2)
    expect(out[0].offers).toMatchObject({ availability: AVAILABILITY.soldOut, url: 'https://www.puntoticket.com/concierto/10-dic' })
    expect(out[1].eventStatus).toBe('https://schema.org/EventCancelled')
    expect(out[1].offers).toBeUndefined()
  })

  it('máximo 10 funciones', () => {
    const dates = Array.from({ length: 14 }, (_, i) => fecha({ date: `2026-12-${String(i + 10).padStart(2, '0')}` }))
    expect(panoramaEventsJsonLd(panorama({ dates }), opts)).toHaveLength(10)
  })
})

describe('toPublicDate: sold_out', () => {
  it('solo true cuenta como agotada', () => {
    const base = { id: 1, event_date: '2026-12-10', start_time: '21:00:00', end_date: null, status: 'scheduled' }
    expect(toPublicDate({ ...base, sold_out: true }, null, '2026-12-06').sold_out).toBe(true)
    expect(toPublicDate({ ...base, sold_out: null }, null, '2026-12-06').sold_out).toBe(false)
    expect(toPublicDate(base, null, '2026-12-06').sold_out).toBe(false)
  })
})
