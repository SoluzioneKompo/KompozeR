/** Locale-aware formatting helpers shared by the CAD configurator components. */
import { getIntlLocale } from '@/i18n/format';

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(getIntlLocale(), {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** Formats BOM or pricing values using localized euro currency. */
export function formatPrice(value: number): string {
  return new Intl.NumberFormat(getIntlLocale(), {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(value);
}

/** Formats a millimeter measurement as centimeters for display (storage stays in mm). */
export function formatCm(valueMm: number): string {
  const cm = Math.round((valueMm / 10) * 10) / 10;
  return `${Number.isInteger(cm) ? cm : cm.toFixed(1)} cm`;
}

