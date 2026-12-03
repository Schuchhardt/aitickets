// Imagen de una entrada (PNG 1080×1920) para guardarla en el teléfono: el botón "Guardar entrada como imagen" de la
// tarjeta (TicketInfo.vue) en la confirmación de pago, la página de la orden y la de la entrada. Es la alternativa
// para quien no recibió el correo (rebotó, el email se escribió mal o cayó en spam): queda en la galería y se muestra
// en la puerta como cualquier QR.
//
// Se dibuja en un <canvas> en el navegador (sin html2canvas ni servidor): los datos ya están en la página y el QR es
// el mismo de la tarjeta (event_attendees.qr_code, el que lee el validador). Lleva el logo de AI Tickets, el nombre del
// evento, la función y el lugar, el tipo de entrada, el titular y "Entrada N de M". El QR va sobre blanco, con zona
// de silencio y módulos de tamaño entero (nítido para el escáner).
//
// layoutTicketImage (posiciones, puro) y drawTicketImage (pinta) van separados para probar que ningún texto se sale
// con nombres largos (tests/unit/ticket-image.test.mjs).
import QRCode from "qrcode";

export const TICKET_IMAGE_WIDTH = 1080;
export const TICKET_IMAGE_HEIGHT = 1920;

const W = TICKET_IMAGE_WIDTH;
const H = TICKET_IMAGE_HEIGHT;
const M = 72; // margen lateral
const CW = W - 2 * M; // ancho de contenido
const CARD_PAD = 56;
const INNER_W = CW - 2 * CARD_PAD;

const HEADER_TOP = 88;
const LOGO_H = 60;
const BLOCK_TOP = HEADER_TOP + LOGO_H + 56; // bajo el logo
const FOOTER_TOP = H - 172; // "Muestra este código en la puerta"
const BLOCK_BOTTOM = FOOTER_TOP - 44; // la tarjeta termina antes del pie
const QR_MAX = 740;
const QR_MIN = 520;
const QR_GAP = 40; // entre el tipo de entrada y el QR
// Zona de silencio dibujada dentro del cuadro del QR: con QR_GAP arriba, 44 px abajo y el margen de la tarjeta a los
// lados, el QR queda con más de los 4 módulos en blanco que pide el estándar, y así sale más grande
const QR_QUIET = 2;
const NOTCH_R = 26;

const INK = "#0a0a0b";
const LIME = "#a3e635";
const WHITE = "#ffffff";
const MUTED = "#a1a1aa";
const DIM = "#71717a";
const SOFT = "#e4e4e7";
const CARD_MUTED = "#6b7280";
const CARD_LINE = "#d4d4d8";

const DISPLAY = '"Unbounded", "Prompt", system-ui, sans-serif';
const BODY = '"Prompt", system-ui, sans-serif';
const display = (size) => `700 ${size}px ${DISPLAY}`;
const body = (weight, size) => `${weight} ${size}px ${BODY}`;

// Logo para fondo oscuro (letras blancas sobre negro): se pinta con "lighten" para que su negro tome el fondo
export const TICKET_IMAGE_LOGO = "/logo-dark.png";

const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Parte `text` en líneas de a lo más `maxWidth` (measure(str) → ancho). Una palabra más ancha que la línea se corta por letras. */
export function wrapText(text, maxWidth, measure) {
  const lines = [];
  let line = "";
  for (const word of clean(text).split(" ").filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (measure(word) <= maxWidth) {
      line = word;
      continue;
    }
    let chunk = "";
    for (const ch of Array.from(word)) {
      if (!chunk || measure(chunk + ch) <= maxWidth) chunk += ch;
      else {
        lines.push(chunk);
        chunk = ch;
      }
    }
    line = chunk;
  }
  if (line) lines.push(line);
  return lines;
}

/** Deja `maxLines` líneas; si sobran, la última termina en "…" y sigue cabiendo en `maxWidth`. */
export function clampLines(lines, maxLines, maxWidth, measure) {
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = Array.from(kept[maxLines - 1]);
  while (last.length && measure(`${last.join("")}…`) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.join("").replace(/[\s.,;:·-]+$/, "")}…`;
  return kept;
}

/**
 * El tamaño más grande de `sizes` (de mayor a menor) con el que el texto cabe en `maxLines` líneas de `maxWidth`. Si
 * ninguno alcanza, el menor recortado con "…". measureAt(size, str) → ancho.
 */
export function fitText(text, { maxWidth, maxLines, sizes, measureAt }) {
  for (const size of sizes) {
    const lines = wrapText(text, maxWidth, (s) => measureAt(size, s));
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  const measure = (s) => measureAt(size, s);
  return { size, lines: clampLines(wrapText(text, maxWidth, measure), maxLines, maxWidth, measure) };
}

/** "entrada-fiesta-de-verano-2-de-3.png" (sin tildes ni símbolos: así lo acepta cualquier galería o sistema). */
export function ticketImageFileName({ eventName, position = 1, total = 1 } = {}) {
  const slug = clean(eventName)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  const parts = ["entrada", slug || "evento"];
  if (Number(total) > 1) parts.push(`${Number(position) || 1}-de-${Number(total)}`);
  return `${parts.join("-")}.png`;
}

// Navegadores dentro de apps (Instagram, Facebook, TikTok, Gmail, LinkedIn, ...): no descargan archivos y casi nunca
// abren la hoja de compartir (la descarga falla sin aviso). Además de los conocidos por nombre, cualquier WebView: en
// iOS no lleva "Safari/" (Safari, Chrome, Firefox y la vista de Safari dentro de apps sí); en Android lleva "; wv)".
const IN_APP_RE = /\b(Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat)/i;
export function isInAppBrowser(ua = "") {
  const s = String(ua);
  if (IN_APP_RE.test(s)) return true;
  if (/iPhone|iPad|iPod/i.test(s) && /AppleWebKit/i.test(s) && !/Safari\//i.test(s)) return true;
  return /Android/i.test(s) && /; wv\)/.test(s);
}

/** Datos de la tarjeta normalizados (los mismos que muestra TicketInfo.vue). */
function normalize(data = {}) {
  const total = Math.max(1, Number(data.total) || 1);
  return {
    eventName: clean(data.eventName) || "Evento",
    when: clean(data.when),
    where: clean(data.where),
    ticketName: clean(data.ticketName) || "Entrada",
    holder: clean(data.holder),
    position: Math.min(total, Math.max(1, Number(data.position) || 1)),
    total,
  };
}

const run = (font, color, lines, lineHeight, x, y, align = "left", tracking = 0) => ({ font, color, lines, lineHeight, x, y, align, tracking });

/**
 * Posiciones de todo lo que va en la imagen. measureAt(font, text) → ancho en px (ctx.measureText en el navegador).
 * La cabecera (evento, función, lugar) y la tarjeta del QR se centran en vertical entre el logo y el pie; el QR se
 * achica (hasta QR_MIN) solo si los textos son muy largos.
 */
export function layoutTicketImage(data, measureAt) {
  const d = normalize(data);
  const at = (fontOf) => (size, text) => measureAt(fontOf(size), text);

  const title = fitText(d.eventName, { maxWidth: CW, maxLines: 3, sizes: [84, 76, 68, 60, 54, 48, 44], measureAt: at(display) });
  const titleLH = Math.round(title.size * 1.14);
  const when = d.when ? fitText(d.when, { maxWidth: CW, maxLines: 2, sizes: [38, 34], measureAt: at((s) => body(500, s)) }) : null;
  const whenLH = when ? Math.round(when.size * 1.32) : 0;
  const where = d.where ? fitText(d.where, { maxWidth: CW, maxLines: 2, sizes: [32, 28], measureAt: at((s) => body(400, s)) }) : null;
  const whereLH = where ? Math.round(where.size * 1.36) : 0;

  const type = fitText(d.ticketName.toUpperCase(), { maxWidth: INNER_W, maxLines: 2, sizes: [30, 26], measureAt: at((s) => body(600, s)) });
  const typeLH = Math.round(type.size * 1.3);
  const holder = d.holder ? fitText(d.holder, { maxWidth: INNER_W, maxLines: 2, sizes: [42, 36], measureAt: at((s) => body(600, s)) }) : null;
  const holderLH = holder ? Math.round(holder.size * 1.28) : 0;
  const LABEL_H = 34;

  const headH = title.lines.length * titleLH + (when ? 22 + when.lines.length * whenLH : 0) + (where ? 6 + where.lines.length * whereLH : 0);
  const GAP = 56;
  // Talón (bajo la línea perforada): "A nombre de" + titular. Sin titular, la tarjeta termina en el QR.
  const stubH = holder ? 44 + 44 + LABEL_H + 6 + holder.lines.length * holderLH : 0;
  const cardFixed = CARD_PAD + type.lines.length * typeLH + QR_GAP + stubH + CARD_PAD;
  const available = BLOCK_BOTTOM - BLOCK_TOP;
  const qrSize = Math.max(QR_MIN, Math.min(QR_MAX, available - headH - GAP - cardFixed));
  const blockH = headH + GAP + cardFixed + qrSize;
  let y = Math.round(BLOCK_TOP + Math.max(0, (available - blockH) / 2));

  const texts = [];
  texts.push(run(display(title.size), WHITE, title.lines, titleLH, M, y));
  y += title.lines.length * titleLH;
  if (when) {
    y += 22;
    texts.push(run(body(500, when.size), LIME, when.lines, whenLH, M, y));
    y += when.lines.length * whenLH;
  }
  if (where) {
    y += 6;
    texts.push(run(body(400, where.size), MUTED, where.lines, whereLH, M, y));
    y += where.lines.length * whereLH;
  }
  y += GAP;

  const card = { x: M, y, w: CW, h: cardFixed + qrSize, r: 44 };
  let cy = y + CARD_PAD;
  texts.push(run(body(600, type.size), CARD_MUTED, type.lines, typeLH, W / 2, cy, "center"));
  cy += type.lines.length * typeLH + QR_GAP;
  const qr = { x: Math.round((W - qrSize) / 2), y: cy, size: qrSize };
  cy += qrSize;
  let perforation = null;
  if (holder) {
    cy += 44;
    perforation = { y: cy, x1: M, x2: M + CW, r: NOTCH_R };
    cy += 44;
    texts.push(run(body(600, 24), CARD_MUTED, ["A NOMBRE DE"], LABEL_H, W / 2, cy, "center", 3));
    cy += LABEL_H + 6;
    texts.push(run(body(600, holder.size), INK, holder.lines, holderLH, W / 2, cy, "center"));
  }

  // Cabecera: logo a la izquierda y "ENTRADA 2 DE 3" a la derecha; pie: instrucción y dominio
  const kicker = d.total > 1 ? `ENTRADA ${d.position} DE ${d.total}` : "ENTRADA";
  texts.push(run(body(600, 26), LIME, [kicker], LOGO_H, W - M, HEADER_TOP, "right", 3));
  texts.push(run(body(500, 32), SOFT, ["Muestra este código en la puerta"], 44, W / 2, FOOTER_TOP, "center"));
  texts.push(run(body(500, 26), DIM, ["aitickets.cl"], 36, W / 2, FOOTER_TOP + 52, "center"));

  return {
    width: W,
    height: H,
    logo: { x: M, y: HEADER_TOP, h: LOGO_H },
    card,
    qr,
    perforation,
    texts,
    bottom: card.y + card.h,
  };
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setTracking(ctx, px) {
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`;
}

function drawText(ctx, t) {
  ctx.font = t.font;
  ctx.fillStyle = t.color;
  ctx.textAlign = t.align;
  ctx.textBaseline = "middle";
  setTracking(ctx, t.tracking);
  t.lines.forEach((line, i) => ctx.fillText(line, t.x, t.y + t.lineHeight * i + t.lineHeight / 2));
  setTracking(ctx, 0);
}

/** QR como cuadrados negros de tamaño entero (corridas horizontales unidas), centrado en `box` con zona de silencio. */
function drawQr(ctx, qr, box) {
  const n = qr.modules.size;
  const quiet = QR_QUIET;
  const cells = n + quiet * 2;
  const cell = Math.max(1, Math.floor(box.size / cells));
  const size = cell * cells;
  const x0 = Math.round(box.x + (box.size - size) / 2);
  const y0 = Math.round(box.y + (box.size - size) / 2);
  ctx.fillStyle = WHITE;
  ctx.fillRect(x0, y0, size, size);
  ctx.fillStyle = "#000000";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.modules.get(r, c)) {
        c++;
        continue;
      }
      let end = c;
      while (end + 1 < n && qr.modules.get(r, end + 1)) end++;
      ctx.fillRect(x0 + (quiet + c) * cell, y0 + (quiet + r) * cell, (end - c + 1) * cell, cell);
      c = end + 1;
    }
  }
}

/** Pinta la imagen según el layout. assets: { logo: HTMLImageElement | null, qr: QRCode.create(...) }. */
export function drawTicketImage(ctx, layout, { logo, qr }) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, layout.width, layout.height);

  if (logo && logo.naturalWidth) {
    const w = Math.round((layout.logo.h * logo.naturalWidth) / logo.naturalHeight);
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    ctx.globalCompositeOperation = "lighten";
    ctx.drawImage(logo, layout.logo.x, layout.logo.y, w, layout.logo.h);
    ctx.restore();
  } else {
    drawText(ctx, run(display(40), WHITE, ["AI TICKETS"], layout.logo.h, layout.logo.x, layout.logo.y));
  }

  const { card } = layout;
  ctx.fillStyle = WHITE;
  roundedRect(ctx, card.x, card.y, card.w, card.h, card.r);
  ctx.fill();

  const p = layout.perforation;
  if (p) {
    // Muescas laterales del color del fondo y línea punteada: el "talón" de la entrada
    ctx.fillStyle = INK;
    for (const x of [p.x1, p.x2]) {
      ctx.beginPath();
      ctx.arc(x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.strokeStyle = CARD_LINE;
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(p.x1 + p.r + 16, p.y);
    ctx.lineTo(p.x2 - p.r - 16, p.y);
    ctx.stroke();
    ctx.restore();
  }

  drawQr(ctx, qr, layout.qr);
  for (const t of layout.texts) drawText(ctx, t);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
    img.src = src;
  });
}

/** Espera las fuentes de la marca (ya declaradas por global.css) con un tope: sin ellas, se dibuja con las del sistema. */
async function loadFonts(sample) {
  const fonts = typeof document !== "undefined" ? document.fonts : null;
  if (!fonts?.load) return;
  const loads = ["700 64px Unbounded", "400 32px Prompt", "500 32px Prompt", "600 32px Prompt"].map((f) => fonts.load(f, sample).catch(() => []));
  await Promise.race([Promise.all(loads), new Promise((resolve) => setTimeout(resolve, 3000))]);
}

/**
 * PNG de la entrada. data: { qrCode, eventName, when, where, ticketName, holder, position, total }.
 * Solo en el navegador (canvas). Lanza un error si la entrada no tiene QR o el navegador no puede generar la imagen.
 */
export async function renderTicketImage(data, { logoSrc = TICKET_IMAGE_LOGO } = {}) {
  if (!data?.qrCode) throw new Error("La entrada no tiene código QR");
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas no disponible");

  const sample = [data.eventName, data.when, data.where, data.ticketName, data.holder].filter(Boolean).join(" ") || "AI Tickets";
  const [logo] = await Promise.all([loadImage(logoSrc).catch(() => null), loadFonts(sample)]);
  const measureAt = (font, text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  drawTicketImage(ctx, layoutTicketImage(data, measureAt), { logo, qr: QRCode.create(String(data.qrCode), { errorCorrectionLevel: "M" }) });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  // Libera la memoria del canvas de inmediato (Safari en iOS tiene un tope bajo)
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error("No se pudo generar la imagen");
  return blob;
}

/** Descarga un Blob con nombre de archivo (computador y navegadores que soportan `download`). */
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function browserEnv() {
  const ua = navigator.userAgent || "";
  return {
    inApp: isInAppBrowser(ua),
    touch: typeof window.matchMedia === "function" ? window.matchMedia("(pointer: coarse)").matches : /Android|iPhone|iPad|iPod/i.test(ua),
    canDownload: "download" in HTMLAnchorElement.prototype,
  };
}

/**
 * Guarda la imagen: en el celular abre la hoja de compartir con el archivo ("Guardar imagen" la deja en Fotos o la
 * Galería); en el computador la descarga. Devuelve:
 *   'shared' | 'downloaded' | 'cancelled' (cerró la hoja de compartir)
 *   'fallback': este navegador no la puede guardar solo (el de Instagram o Facebook, o Safari perdió el gesto del
 *               toque): hay que mostrar la imagen para guardarla con una pulsación larga o una captura.
 * Con fallback: false (botón de la vista de la imagen) no se devuelve 'fallback': se intenta la descarga igual.
 * Solo pasa el archivo a navigator.share (con texto o link, iOS deja de ofrecer "Guardar imagen").
 */
export async function saveTicketImage(blob, fileName, { fallback = true, env = browserEnv() } = {}) {
  if (fallback && env.inApp) return "fallback";
  if (env.touch && typeof File === "function" && typeof navigator.canShare === "function") {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return "shared";
      } catch (err) {
        if (err?.name === "AbortError") return "cancelled";
        if (fallback) return "fallback";
      }
    }
  }
  if (!env.canDownload && fallback) return "fallback";
  downloadBlob(blob, fileName);
  return "downloaded";
}
