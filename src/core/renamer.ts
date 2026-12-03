import type { NamingSettings } from './types';
import {
  extractSurname,
  formatFioInitial,
  formatFioShort,
  normalizeFioToNominative,
} from './fioDeclension';

export const DEFAULT_NAMING_SETTINGS: NamingSettings = {
  template: '{number} {fio}',
  normalizeFioCase: true,
  fioFormat: 'initial',
  slashReplacement: ' ',
  missingNumberLabel: 'БН',
  missingFioLabel: 'Без ФИО',
};

export const TEMPLATE_PRESETS: Array<{ id: string; label: string; template: string }> = [
  { id: 'standard', label: '650 ПР Искалиев Т', template: '{number} {fio}' },
  { id: 'with_word', label: 'Приказ 650 ПР Искалиев Т', template: 'Приказ {number} {fio}' },
  { id: 'with_date', label: '12 02 2026 650 ПР Искалиев Т', template: '{date} {number} {fio}' },
  { id: 'fio_first', label: 'Искалиев Т 650 ПР', template: '{fio} {number}' },
];

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

// Strict ЭХД/ECM-safe character set: Russian/Kazakh Cyrillic letters, ASCII Latin letters, ASCII digits, and whitespace.
// Strips dots, hyphens, underscores, №, quotes, brackets, and Unicode modifier/symbol characters.
const DISALLOWED_FILENAME_CHARS_RE = /[^A-Za-zА-Яа-яЁёӘәІіҢңҒғҮүҰұҚқӨөҺһ0-9\s]/g;

/**
 * Sanitizes a filename or filename segment for Windows, macOS, Linux, and ЭХД/ECM systems.
 * Allows only Russian/Kazakh/Latin letters, ASCII digits, and single spaces —
 * strips dots (.), underscores, hyphens, №, and all other special characters.
 */
export function sanitizeFileNamePart(
  value: string,
  slashReplacement: ' ' | '' = ' ',
): string {
  let clean = value
    .normalize('NFC')
    // Remove invisible formatting chars (soft hyphen, zero-width spaces, BOM) without splitting words
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    // Drop stray combining marks remaining after NFC normalization
    .replace(/\p{M}+/gu, '')
    // Strip "Nº" / "N°" number-sign variants produced by Word/PDF/OCR
    .replace(/(?:^|[\s(])[NН][°º](?=\s|\d|$)/gi, ' ')
    // Replace forward/back/typographic slashes cleanly per setting
    .replace(/[\\/⁄∕]+/g, slashReplacement)
    // Replace every disallowed character (including dots, hyphens, underscores, punctuation) with space
    .replace(DISALLOWED_FILENAME_CHARS_RE, ' ')
    // Normalize any whitespace (including NBSP/tabs/newlines) to single ASCII space
    .replace(/\s+/g, ' ')
    .trim();

  if (WINDOWS_RESERVED_NAMES.has(clean.toUpperCase())) {
    clean = `Файл ${clean}`;
  }

  return clean;
}

/**
 * Normalizes a file extension to a lowercase ASCII alphanumeric token without dots (e.g. ".DOCX" -> "docx").
 * Returns empty string for missing or "unknown" extensions.
 */
export function sanitizeFileExtension(extension: string): string {
  const trimmed = extension.trim();
  if (!trimmed || trimmed.toLowerCase() === 'unknown') return '';
  return trimmed
    .replace(/^\.+/, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toLowerCase();
}

/**
 * Applies user FIO normalization and brevity settings (full, short "Иванов И.И.", initial "Искалиев Т.", surname).
 */
export function formatFioBySettings(
  rawFio: string,
  nominativeFio: string,
  settings: Pick<NamingSettings, 'normalizeFioCase' | 'fioFormat'>,
): string {
  const source = (settings.normalizeFioCase ? nominativeFio || normalizeFioToNominative(rawFio) : rawFio).trim();
  if (!source) return '';

  if (settings.fioFormat === 'initial') {
    return formatFioInitial(source);
  }
  if (settings.fioFormat === 'short') {
    return formatFioShort(source);
  }
  if (settings.fioFormat === 'surname') {
    return extractSurname(source);
  }
  return source;
}

function stripExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(0, idx) : fileName;
}

/**
 * Builds the sanitized base filename (without extension) from template and order metadata.
 * Never includes dots or special symbols, guaranteeing no double dots before the file extension.
 */
export function buildBaseFileName(params: {
  orderNumber: string;
  fio: string;
  orderDate?: string | null;
  originalName: string;
  settings: NamingSettings;
}): string {
  const { orderNumber, fio, orderDate, originalName, settings } = params;

  const numVal =
    sanitizeFileNamePart(orderNumber, settings.slashReplacement) ||
    sanitizeFileNamePart(settings.missingNumberLabel, settings.slashReplacement);
  const fioVal =
    sanitizeFileNamePart(fio, settings.slashReplacement) ||
    sanitizeFileNamePart(settings.missingFioLabel, settings.slashReplacement);
  const dateVal = sanitizeFileNamePart(orderDate ?? '', settings.slashReplacement);
  const origVal = sanitizeFileNamePart(stripExtension(originalName), settings.slashReplacement);

  const rendered = settings.template
    .replace(/\{number\}/g, () => numVal)
    .replace(/\{fio\}/g, () => fioVal)
    .replace(/\{date\}/g, () => dateVal)
    .replace(/\{orig\}/g, () => origVal);

  let sanitized = sanitizeFileNamePart(rendered, settings.slashReplacement);
  if (!sanitized) {
    sanitized = sanitizeFileNamePart(`${numVal} ${fioVal}`, settings.slashReplacement) || origVal || 'Приказ';
  }

  if (sanitized.length > 180) {
    sanitized = sanitized.slice(0, 180).trim();
    if (WINDOWS_RESERVED_NAMES.has(sanitized.toUpperCase())) {
      sanitized = `Файл ${sanitized}`;
    }
  }

  return sanitized;
}

/**
 * Resolves final filenames across a batch of documents, appending " 2", " 3"
 * case-insensitively whenever collisions occur.
 */
export function resolveBatchFileNames<
  T extends {
    originalName: string;
    extension: string;
    editedNumber: string;
    editedFio: string;
    parsed: { orderDate: string | null };
  },
>(
  items: T[],
  settings: NamingSettings,
): Array<{ finalFileName: string; hasCollisionSuffix: boolean }> {
  const usedNames = new Map<string, number>();

  return items.map((item) => {
    const cleanExt = sanitizeFileExtension(item.extension);
    const ext = cleanExt ? `.${cleanExt}` : '';
    const base = buildBaseFileName({
      orderNumber: item.editedNumber,
      fio: item.editedFio,
      orderDate: item.parsed.orderDate,
      originalName: item.originalName,
      settings,
    });

    const candidateLower = `${base}${ext}`.toLowerCase();
    const seenCount = usedNames.get(candidateLower) ?? 0;

    if (seenCount === 0) {
      usedNames.set(candidateLower, 1);
      return {
        finalFileName: `${base}${ext}`,
        hasCollisionSuffix: false,
      };
    }

    let suffixNum = seenCount + 1;
    let uniqueName = `${base} ${suffixNum}${ext}`;
    while (usedNames.has(uniqueName.toLowerCase())) {
      suffixNum++;
      uniqueName = `${base} ${suffixNum}${ext}`;
    }

    usedNames.set(candidateLower, suffixNum);
    usedNames.set(uniqueName.toLowerCase(), 1);
    return {
      finalFileName: uniqueName,
      hasCollisionSuffix: true,
    };
  });
}
