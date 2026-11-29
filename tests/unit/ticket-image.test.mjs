// Imagen descargable de la entrada (src/lib/ticketImage.js): textos que se ajustan sin salirse, nombre del archivo,
// detección de navegadores dentro de apps y cómo se guarda (compartir en el celular, descarga en el computador).
// El dibujo en sí (canvas) se prueba en el navegador: tests/e2e/ticket-image.spec.ts.
import { describe, it, expect, vi } from 'vitest'
import {
  wrapText,
  clampLines,
  fitText,
  ticketImageFileName,
  isInAppBrowser,
  layoutTicketImage,
  saveTicketImage,
  TICKET_IMAGE_WIDTH,
  TICKET_IMAGE_HEIGHT,
} from '../../src/lib/ticketImage.js'

// Medida aproximada: Unbounded es ancha (~0,8 em por letra) y Prompt más angosta (~0,56 em)
const fontSize = (font) => Number(/(\d+)px/.exec(font)[1])
const measureAt = (font, text) => Array.from(text).length * fontSize(font) * (font.includes('Unbounded') ? 0.8 : 0.56)
const mono = (text) => text.length * 10 // 10 px por letra

const MARGIN = 72
const FOOTER_TOP = TICKET_IMAGE_HEIGHT - 172

const typical = {
  qrCode: 'a'.repeat(64),
  eventName: 'Fiesta de Verano',
  when: 'Sábado 12 de diciembre · 22:00 hrs',
  where: 'Club Subterráneo, Providencia',
  ticketName: 'Entrada General',
  holder: 'Camila Rojas',
  position: 2,
  total: 3,
}

const worst = {
  qrCode: 'b'.repeat(64),
  eventName: 'Festival Internacional de Música Electrónica y Artes Digitales de Santiago Edición Aniversario Diez Años con Invitados Especiales',
  when: 'Viernes 31 de diciembre de 2026 · 23:30 hrs hasta el amanecer del sábado 1 de enero con after incluido',
  where: 'Centro Cultural Estación Mapocho, Av. Presidente Balmaceda 1301, Santiago Centro, Región Metropolitana de Santiago',
  ticketName: 'Mesa VIP Platinum con barra abierta y estacionamiento · invitado 10 de 10',
  holder: 'María de los Ángeles Fernández-Valenzuela Ortúzar de la Fuente Larraín',
  position: 10,
  total: 10,
}

/** Ancho máximo de las líneas de un texto del layout. */
const runWidth = (t) => Math.max(...t.lines.map((l) => measureAt(t.font, l)))

/** Cada texto cabe a lo ancho dentro de los márgenes, según su alineación. */
function expectInsideHorizontally(layout) {
  for (const t of layout.texts) {
    const w = runWidth(t)
    if (t.align === 'left') expect(t.x + w, t.lines.join(' / ')).toBeLessThanOrEqual(TICKET_IMAGE_WIDTH - MARGIN + 0.5)
    if (t.align === 'right') expect(t.x - w, t.lines.join(' / ')).toBeGreaterThanOrEqual(MARGIN - 0.5)
    if (t.align === 'center') expect(w, t.lines.join(' / ')).toBeLessThanOrEqual(TICKET_IMAGE_WIDTH - 2 * MARGIN)
  }
}

describe('wrapText', () => {
  it('parte por palabras sin pasarse del ancho', () => {
    expect(wrapText('uno dos tres cuatro', 80, mono)).toEqual(['uno dos', 'tres', 'cuatro'])
    expect(wrapText('  espacios   de   más  ', 1000, mono)).toEqual(['espacios de más'])
    expect(wrapText('', 100, mono)).toEqual([])
  })

  it('corta por letras una palabra más ancha que la línea', () => {
    expect(wrapText('abcdefghij xy', 40, mono)).toEqual(['abcd', 'efgh', 'ij', 'xy'])
  })
})

describe('clampLines', () => {
  it('deja las líneas pedidas y termina en "…" sin pasarse del ancho', () => {
    const lines = clampLines(['primera', 'segunda', 'tercera'], 2, 80, mono)
    expect(lines).toHaveLength(2)
    expect(lines[1].endsWith('…')).toBe(true)
    expect(mono(lines[1])).toBeLessThanOrEqual(80)
  })

  it('no toca lo que ya cabe', () => {
    expect(clampLines(['a', 'b'], 2, 80, mono)).toEqual(['a', 'b'])
  })
})

describe('fitText', () => {
  it('elige el tamaño más grande con el que cabe', () => {
    const measure = (size, text) => text.length * size
    // "hola mundo" a 10 px = 100 px: cabe en una línea de 120
    expect(fitText('hola mundo', { maxWidth: 120, maxLines: 1, sizes: [20, 10], measureAt: measure })).toEqual({ size: 10, lines: ['hola mundo'] })
    expect(fitText('hola mundo', { maxWidth: 120, maxLines: 2, sizes: [20, 10], measureAt: measure })).toEqual({ size: 20, lines: ['hola', 'mundo'] })
  })

  it('si no cabe con ninguno, usa el menor y recorta con "…"', () => {
    const fit = fitText('a b c d e f g h', { maxWidth: 30, maxLines: 2, sizes: [20, 10], measureAt: (s, t) => t.length * s })
    expect(fit.size).toBe(10)
    expect(fit.lines).toHaveLength(2)
    expect(fit.lines[1].endsWith('…')).toBe(true)
  })
})

describe('ticketImageFileName', () => {
  it('sin tildes ni símbolos, con la posición si hay varias entradas', () => {
    expect(ticketImageFileName({ eventName: 'Fiesta de Año Nuevo ¡2027!', position: 2, total: 3 })).toBe('entrada-fiesta-de-ano-nuevo-2027-2-de-3.png')
    expect(ticketImageFileName({ eventName: 'Stand-up: Ñuñoa', position: 1, total: 1 })).toBe('entrada-stand-up-nunoa.png')
  })

  it('sin nombre del evento usa "evento" y corta los nombres muy largos', () => {
    expect(ticketImageFileName({ eventName: '' })).toBe('entrada-evento.png')
    const long = ticketImageFileName({ eventName: 'palabra '.repeat(30) })
    expect(long.length).toBeLessThanOrEqual('entrada-'.length + 60 + '.png'.length)
    expect(long).not.toMatch(/--|-\.png$/)
  })
})

describe('isInAppBrowser', () => {
  it('detecta los navegadores de Instagram, Facebook y TikTok', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0')).toBe(true)
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.0;]')).toBe(true)
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_34.0.0')).toBe(true)
  })

  it('detecta cualquier WebView: iOS sin "Safari/" (Gmail, LinkedIn) y Android con "; wv)"', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148')).toBe(true)
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0 Mobile Safari/537.36')).toBe(true)
  })

  it('no confunde Safari, Chrome, Firefox ni textos parecidos', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe(false)
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0 Mobile/15E148 Safari/604.1')).toBe(false)
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/126.0 Mobile/15E148 Safari/605.1.15')).toBe(false)
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36')).toBe(false)
    expect(isInAppBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15')).toBe(false)
    expect(isInAppBrowser('SomeOnline/1.0')).toBe(false)
    expect(isInAppBrowser('')).toBe(false)
  })
})

describe('layoutTicketImage', () => {
  it('entrada típica: QR grande, todo dentro de los márgenes y sobre el pie', () => {
    const layout = layoutTicketImage(typical, measureAt)
    expect(layout.width).toBe(1080)
    expect(layout.height).toBe(1920)
    expect(layout.qr.size).toBe(740)
    expect(layout.bottom).toBeLessThanOrEqual(FOOTER_TOP - 44)
    expectInsideHorizontally(layout)
    // El QR queda dentro de la tarjeta blanca
    expect(layout.qr.y).toBeGreaterThan(layout.card.y)
    expect(layout.qr.y + layout.qr.size).toBeLessThan(layout.card.y + layout.card.h)
    expect(layout.qr.x).toBeGreaterThanOrEqual(layout.card.x)
    expect(layout.qr.x + layout.qr.size).toBeLessThanOrEqual(layout.card.x + layout.card.w)
  })

  it('lleva el evento, la función, el lugar, el tipo, el titular y la posición', () => {
    const all = layoutTicketImage(typical, measureAt).texts.map((t) => t.lines.join(' ')).join(' | ')
    for (const part of ['Fiesta de Verano', 'Sábado 12 de diciembre · 22:00 hrs', 'Club Subterráneo, Providencia', 'ENTRADA GENERAL', 'A NOMBRE DE', 'Camila Rojas', 'ENTRADA 2 DE 3', 'Muestra este código en la puerta', 'aitickets.cl']) {
      expect(all).toContain(part)
    }
  })

  it('textos larguísimos: se achican o recortan y nada pisa el pie', () => {
    const layout = layoutTicketImage(worst, measureAt)
    expect(layout.bottom).toBeLessThanOrEqual(FOOTER_TOP - 44)
    expect(layout.qr.size).toBeGreaterThanOrEqual(520)
    expectInsideHorizontally(layout)
    const title = layout.texts[0]
    expect(title.lines.length).toBeLessThanOrEqual(3)
    expect(title.lines.at(-1).endsWith('…')).toBe(true)
    // La cabecera termina antes de la tarjeta
    const header = layout.texts.filter((t) => t.y < layout.card.y)
    for (const t of header) expect(t.y + t.lines.length * t.lineHeight).toBeLessThanOrEqual(layout.card.y)
  })

  it('sin titular no hay talón y con una sola entrada dice solo "ENTRADA"', () => {
    const layout = layoutTicketImage({ ...typical, holder: '', position: 1, total: 1, when: '', where: '' }, measureAt)
    expect(layout.perforation).toBeNull()
    const all = layout.texts.flatMap((t) => t.lines)
    expect(all).not.toContain('A NOMBRE DE')
    expect(all).toContain('ENTRADA')
    expect(all.some((l) => /DE \d/.test(l))).toBe(false)
  })

  it('sin nombre de evento ni tipo usa textos por defecto', () => {
    const all = layoutTicketImage({ qrCode: 'x' }, measureAt).texts.flatMap((t) => t.lines)
    expect(all).toContain('Evento')
    expect(all).toContain('ENTRADA')
  })
})

describe('saveTicketImage', () => {
  const blob = new Blob(['png'], { type: 'image/png' })
  const mobile = { inApp: false, touch: true, canDownload: true }

  function stubDownload() {
    const anchor = { click: vi.fn(), remove: vi.fn(), style: {} }
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor), body: { appendChild: vi.fn() } })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:entrada')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    return anchor
  }

  it('en el celular comparte solo el archivo (así iOS ofrece "Guardar imagen")', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { canShare: () => true, share })
    expect(await saveTicketImage(blob, 'entrada.png', { env: mobile })).toBe('shared')
    const [arg] = share.mock.calls[0]
    expect(Object.keys(arg)).toEqual(['files'])
    expect(arg.files[0].name).toBe('entrada.png')
    expect(arg.files[0].type).toBe('image/png')
  })

  it('cerrar la hoja de compartir no es un error; otro fallo muestra la imagen', async () => {
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' })) })
    expect(await saveTicketImage(blob, 'e.png', { env: mobile })).toBe('cancelled')
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' })) })
    expect(await saveTicketImage(blob, 'e.png', { env: mobile })).toBe('fallback')
  })

  it('en el navegador de Instagram o Facebook muestra la imagen sin intentar nada', async () => {
    const share = vi.fn()
    vi.stubGlobal('navigator', { canShare: () => true, share })
    expect(await saveTicketImage(blob, 'e.png', { env: { ...mobile, inApp: true } })).toBe('fallback')
    expect(share).not.toHaveBeenCalled()
  })

  it('en el computador descarga el PNG con su nombre', async () => {
    const anchor = stubDownload()
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn() })
    expect(await saveTicketImage(blob, 'entrada-fiesta.png', { env: { inApp: false, touch: false, canDownload: true } })).toBe('downloaded')
    expect(anchor.download).toBe('entrada-fiesta.png')
    expect(anchor.href).toBe('blob:entrada')
    expect(anchor.click).toHaveBeenCalled()
  })

  it('desde la vista de la imagen (fallback: false) descarga si no puede compartir', async () => {
    const anchor = stubDownload()
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' })) })
    expect(await saveTicketImage(blob, 'e.png', { fallback: false, env: mobile })).toBe('downloaded')
    expect(anchor.click).toHaveBeenCalled()
  })
})
