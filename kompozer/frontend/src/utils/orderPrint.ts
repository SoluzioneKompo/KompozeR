/**
 * Builds and downloads a printable PDF for an order: configuration name,
 * full shelf assembly schema (with a measurement on every foot/upright/
 * terminal segment and the width of every shelf), BOM/items with pricing,
 * and shipping details.
 *
 * Reuses computeAssemblyGeometry — the same geometry CadView.vue renders
 * as an SVG — so the printed schema matches what the customer designed.
 */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { cadService } from '@/services/cadService';
import { computeAssemblyGeometry, type AssemblyPiece } from '@/utils/cadAssembly';
import { formatCurrencyFromCents } from '@/i18n/format';
import { i18n } from '@/i18n';
import type { BomItem, Category, ColumnDesign, ColumnPlan, TerminalSelection } from '@/types/cad';
import type { Order } from '@/types/order';

/** Short sigla printed next to a QUADRO shelf: N(ormale) / B(ordo) / I(ntermedio). */
const SHELF_ROLE_LETTER: Record<string, string> = {
  NORMALE: 'N',
  BORDO: 'B',
  INTERMEDIO: 'I',
};

const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const MARGIN_MM = 15;
const SCHEMA_HEIGHT_MM = 190;
/**
 * Legend explaining the schema (piece colors, QUADRO shelf sigla N/B/I),
 * drawn below the schema. Optional: place the PNG at
 * kompozer/frontend/public/schema-legend.png — served as-is by Vite, so the
 * printed PDF just skips it (no crash) until the file exists.
 */
const LEGEND_IMAGE_URL = '/Legenda.png';
const LEGEND_MAX_WIDTH_MM = 240;
const LEGEND_MAX_HEIGHT_MM = 110;
/** Kompo brand accent (legno naturale) — see --color-admin-accent in tokens.css. */
const KOMPO_ACCENT: [number, number, number] = [138, 109, 79];

/** Piece colors mirror CadView.vue's SVG schema (.assembly-piece--*), i.e. cadService tokens. */
const PIECE_FILL: Record<AssemblyPiece['kind'], [number, number, number]> = {
  foot: KOMPO_ACCENT, // --color-admin-accent
  upright: KOMPO_ACCENT, // --color-admin-accent
  terminal: [85, 85, 85], // --color-text-secondary
  shelf: [236, 236, 236], // --color-accent-subtle
};

function t(key: string): string {
  return i18n.global.t(key);
}

/** Formats a millimeter measurement as centimeters — mirrors CadView.vue's formatCm. */
function formatCm(valueMm: number): string {
  const cm = Math.round((valueMm / 10) * 10) / 10;
  return `${Number.isInteger(cm) ? cm : cm.toFixed(1)} cm`;
}

/** Draws an uppercase bold section title and leaves the font weight reset to normal. */
function drawSectionTitle(doc: jsPDF, text: string, x: number, y: number, fontSize = 14): void {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize);
  doc.setTextColor(0, 0, 0);
  doc.text(text.toUpperCase(), x, y);
  doc.setFont('helvetica', 'normal');
}

/** Draws a "Label: value" pair with a bold label followed by a normal-weight value. */
function drawField(doc: jsPDF, label: string, value: string, x: number, y: number): void {
  doc.setFont('helvetica', 'bold');
  doc.text(label, x, y);
  const labelWidth = doc.getTextWidth(`${label} `);
  doc.setFont('helvetica', 'normal');
  doc.text(value, x + labelWidth, y);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function readImagePixelSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = dataUrl;
  });
}

/** Loads the legend PNG as a data URL sized to fit the reserved legend box. Returns null when not present. */
async function loadLegendImage(): Promise<{ dataUrl: string; widthMm: number; heightMm: number } | null> {
  try {
    const response = await fetch(LEGEND_IMAGE_URL);
    if (!response.ok) {
      return null;
    }

    const dataUrl = await blobToDataUrl(await response.blob());
    const { width, height } = await readImagePixelSize(dataUrl);
    if (width <= 0 || height <= 0) {
      return null;
    }

    const scale = Math.min(LEGEND_MAX_WIDTH_MM / width, LEGEND_MAX_HEIGHT_MM / height);
    return { dataUrl, widthMm: width * scale, heightMm: height * scale };
  } catch {
    return null;
  }
}

/** Heights of the uprights in the order, read from their SKU: the catalog may have changed since. */
function uprightHeightsFromBom(bom: BomItem[]): number[] {
  return bom
    .filter((item) => item.componentType === 'MONTANTE')
    .map((item) => Number(/-(\d+)$/.exec(item.sku)?.[1]))
    .filter((heightMm) => heightMm > 0);
}

async function drawSchemaPage(
  doc: jsPDF,
  title: string,
  columnPlan: ColumnPlan | null,
  columnDesigns: ColumnDesign[],
  terminalSelections: TerminalSelection[],
  category: Category | null,
  bom: BomItem[],
): Promise<void> {
  const geometry = computeAssemblyGeometry(
    category,
    columnPlan,
    columnDesigns,
    terminalSelections,
    null,
    uprightHeightsFromBom(bom),
  );

  drawSectionTitle(doc, title || 'Configuration', MARGIN_MM, MARGIN_MM, 16);

  const contentWidth = PAGE_WIDTH_MM - MARGIN_MM * 2;
  const contentTop = MARGIN_MM + 12;
  const scale =
    geometry.totalWidthMm > 0 && geometry.totalHeightMm > 0
      ? Math.min(contentWidth / geometry.totalWidthMm, SCHEMA_HEIGHT_MM / geometry.totalHeightMm)
      : 1;
  const drawWidth = geometry.totalWidthMm * scale;
  const offsetX = MARGIN_MM + (contentWidth - drawWidth) / 2;

  for (const piece of geometry.pieces) {
    const [r, g, b] = PIECE_FILL[piece.kind];
    const x = offsetX + piece.xMm * scale;
    const y = contentTop + (geometry.totalHeightMm - piece.topMm) * scale;
    const w = piece.widthMm * scale;
    const h = Math.max((piece.topMm - piece.bottomMm) * scale, 0.1);

    doc.setFillColor(r, g, b);
    doc.rect(x, y, w, h, 'F');
    if (piece.isStacked) {
      // Joint with the upright below.
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.3);
      doc.line(x, y + h, x + w, y + h);
    }

    doc.setFontSize(7);
    doc.setTextColor(0, 0, 0);
    if (piece.kind === 'shelf') {
      // Real length of this shelf.
      // QUADRO only: append the shelf role sigla (N/B/I) — legend explains it.
      const roleSuffix = category === 'QUADRO' && piece.role ? ` · ${SHELF_ROLE_LETTER[piece.role]}` : '';
      doc.text(`L = ${formatCm(piece.lengthMm ?? piece.widthMm)}${roleSuffix}`, x + w / 2, y - 1, { align: 'center' });
    } else {
      // Measurement of this foot/upright/terminal segment, next to the piece.
      doc.text(formatCm(piece.topMm - piece.bottomMm), x + w + 0.8, y + h / 2, { baseline: 'middle' });
    }
  }

  const legend = await loadLegendImage();
  if (legend) {
    const legendX = MARGIN_MM + (contentWidth - legend.widthMm) / 2;
    let legendY = contentTop + SCHEMA_HEIGHT_MM;
    if (legendY + legend.heightMm > PAGE_HEIGHT_MM - MARGIN_MM) {
      doc.addPage();
      legendY = MARGIN_MM;
    }
    doc.addImage(legend.dataUrl, legendX, legendY, legend.widthMm, legend.heightMm);
  }
}

function drawOrderPage(doc: jsPDF, order: Order, addPageBefore: boolean): void {
  if (addPageBefore) {
    doc.addPage();
  }

  let cursorY = MARGIN_MM;
  drawSectionTitle(doc, 'Distinta base e prezzi', MARGIN_MM, cursorY);
  cursorY += 6;

  const rows = order.items.map((item) => [
    item.name,
    String(item.quantity),
    formatCurrencyFromCents(item.unitPrice),
    formatCurrencyFromCents(item.unitPrice * item.quantity),
  ]);

  autoTable(doc, {
    startY: cursorY,
    head: [['Articolo', 'Qta', 'Prezzo unit.', 'Totale riga']],
    body: rows,
    styles: { fontSize: 9 },
    headStyles: { fillColor: KOMPO_ACCENT, textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: MARGIN_MM, right: MARGIN_MM },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 20;

  const paidLabel = order.status === 'AWAITING_PAYMENT' ? 'Totale da pagare' : 'Totale pagato';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text(`${paidLabel}: ${formatCurrencyFromCents(order.total)}`, MARGIN_MM, finalY + 8);

  let shippingY = finalY + 20;
  if (shippingY > PAGE_HEIGHT_MM - MARGIN_MM - 45) {
    doc.addPage();
    shippingY = MARGIN_MM;
  }

  drawSectionTitle(doc, t('admin.orders.expedition.title'), MARGIN_MM, shippingY);
  shippingY += 8;

  doc.setFontSize(10);
  const info = order.expeditionInfo;
  if (!info) {
    doc.text('-', MARGIN_MM, shippingY);
    return;
  }

  const leftX = MARGIN_MM;
  const rightX = MARGIN_MM + (PAGE_WIDTH_MM - MARGIN_MM * 2) / 2;
  const rowsData: Array<[string, string, string, string]> = [
    [t('admin.orders.expedition.name'), `${info.name} ${info.surname}`, t('admin.orders.expedition.email'), info.mail],
    [t('admin.orders.expedition.phone'), info.phone, t('admin.orders.expedition.nation'), info.nation],
    [t('admin.orders.expedition.city'), info.city, t('admin.orders.expedition.cap'), info.cap],
  ];

  for (const [leftLabel, leftValue, rightLabel, rightValue] of rowsData) {
    drawField(doc, leftLabel, leftValue, leftX, shippingY);
    drawField(doc, rightLabel, rightValue, rightX, shippingY);
    shippingY += 6;
  }

  drawField(doc, t('admin.orders.expedition.address'), info.address, leftX, shippingY);
  shippingY += 6;

  if (info.deliveryNotes) {
    drawField(doc, t('admin.orders.expedition.deliveryNotes'), info.deliveryNotes, leftX, shippingY);
    shippingY += 6;
  }
}

/** Generates and triggers the download of the order PDF (schema + BOM + shipping). */
export async function printOrder(order: Order): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let hasSchemaPage = false;

  if (order.configId) {
    const config = await cadService.get(order.configId);
    await drawSchemaPage(
      doc,
      order.configName ?? config.name,
      config.columnPlan,
      config.columnDesigns,
      config.terminalSelections,
      config.category,
      config.bom ?? [],
    );
    hasSchemaPage = true;
  }

  drawOrderPage(doc, order, hasSchemaPage);

  doc.save(`ordine-${order.id}.pdf`);
}
