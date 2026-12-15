import {
  ExtractedLineCandidate,
  ExtractionStrategy,
  LabelRecord,
  NameFormattingConfig,
} from '../types/label';

const NOISE_HEADER_PATTERNS = [
  /^(tax\s+)?invoice$/i,
  /^commercial\s+invoice$/i,
  /^receipt$/i,
  /^packing\s+(slip|list)$/i,
  /^delivery\s+(note|slip|challan|receipt|label)$/i,
  /^order\s+(confirmation|summary|details|receipt|slip|id|number|no\.?)$/i,
  /^shipping\s+(label|slip|confirmation|manifest|details|info)$/i,
  /^purchase\s+order$/i,
  /^proforma\s+invoice$/i,
  /^dispatch\s+(note|slip|label|summary)$/i,
  /^statement(\s+of\s+account)?$/i,
  /^quotation$/i,
  /^estimate$/i,
  /^bill\s+of\s+lading$/i,
  /^air\s*waybill$/i,
  /^waybill$/i,
  /^page\s+\d+(\s+of\s+\d+)?$/i,
  /^confidential$/i,
  /^original(\s+for\s+recipient)?$/i,
  /^duplicate$/i,
  /^(date|order\s+date|invoice\s+date|ship\s+date)\s*:?$/i,
  /^(total|subtotal|grand\s+total|net\s+total|amount|balance|tax|gst|cgst|sgst|igst|vat)\b/i,
  /^(description|quantity|qty|price|unit\s+price|sku|item|product|hsn|sac|weight|dimensions?)\b/i,
  /^(payment|cod|cash\s+on\s+delivery|prepaid|surface|express|standard|priority|air|courier)\b/i,
  /^(gstin|gst\s*no|pan\s*no|cin|tin|awb|tracking|barcode|ref\s*no|invoice\s*no|order\s*no)\b/i,
  /^(thank\s+you|please\s+note|terms|conditions|authorized\s+signatory|signature|powered\s+by)/i,
  /^(amazon|flipkart|meesho|shopify|myntra|ajio|delhivery|bluedart|blue\s*dart|dtdc|shiprocket|ecom\s*express|xpressbees|shadowfax|fedex|ups|usps|dhl|aramex|ekart|india\s*post)$/i,
];

// Explicit SENDER / SELLER / RETURN blocks that must NEVER be mistaken for recipient
const SENDER_OR_SELLER_LINE_PATTERNS = [
  /\b(?:ship\s+from|shipped\s+from|from\s+address|sender(?:\s+name|\s+details|\s+address)?|sold\s+by|seller(?:\s+name|\s+details|\s+address)?|return\s+(?:to|address)|if\s+undelivered|undelivered\s+return|vendor|supplier|dispatch(?:ed)?\s+from|billing\s+from|registered\s+office|company\s+name|merchant|warehouse|fulfillment\s+center|store\s+name|brand\s+name|bank\s+name|product\s+name|item\s+name|account\s+name)\b/i,
  /^from\s*[:\-–—]/i,
  /^from$/i,
];

// High-priority explicit RECIPIENT inline labels (must NOT match "Return To:" or "Ship From:")
const RECIPIENT_INLINE_HIGH: { name: string; rx: RegExp }[] = [
  {
    name: 'Recipient Name',
    rx: /\b(?:recipient(?:\s+name)?|receiver(?:\s+name)?|consignee(?:\s+name)?|customer(?:\s+name)?|buyer(?:\s+name)?|client(?:\s+name)?|party(?:\s+name)?|patient(?:\s+name)?|student(?:\s+name)?|member(?:\s+name)?|full\s+name|order\s+by|ordered\s+by)\s*[:\-–—]\s*(.+)/i,
  },
  {
    name: 'Deliver/Ship To',
    rx: /(?<!return\s)\b(?:deliver\s+to|ship\s+to|shipping\s+to|send\s+to|dispatch\s+to|shipping\s+address|delivery\s+address)\s*[:\-–—]\s*(.+)/i,
  },
  {
    name: 'Bill/Sold To',
    rx: /\b(?:bill\s+to|billed\s+to|sold\s+to|invoice\s+to)\s*[:\-–—]\s*(.+)/i,
  },
  {
    name: 'To / Attn',
    rx: /^(?:to|attn|attention|kind\s+attn|c\/o)\s*[:\-–—]\s*(.+)/i,
  },
  {
    name: 'Name field',
    rx: /^name\s*[:\-–—]\s*(.+)/i,
  },
];

// Block headers where the actual recipient name appears on the next line (or directly below in the same column)
const RECIPIENT_BLOCK_HEADERS: { name: string; rx: RegExp; priority: number }[] = [
  {
    name: 'Deliver/Ship To block',
    rx: /^(?:deliver\s+to|ship\s+to|shipping\s+to|shipping\s+address|delivery\s+address|recipient(?:\s+details|\s+address|\s+name)?|receiver(?:\s+details|\s+address)?|consignee(?:\s+details|\s+address)?|customer(?:\s+details|\s+address|\s+name)?|buyer(?:\s+details|\s+address)?|dispatch\s+to|send\s+to)\s*[:\-–—]?\s*$/i,
    priority: 1,
  },
  {
    name: 'To block',
    rx: /^(?:to|attn|attention|kind\s+attn)\s*[:\-–—]?\s*$/i,
    priority: 2,
  },
  {
    name: 'Bill/Sold To block',
    rx: /^(?:bill\s+to|billed\s+to|billing\s+address|sold\s+to|client(?:\s+details)?|party(?:\s+details)?)\s*[:\-–—]?\s*$/i,
    priority: 3,
  },
];

const ORDER_REF_PATTERNS: RegExp[] = [
  /(?:order\s*(?:id|no\.?|number|#)|invoice\s*(?:id|no\.?|number|#)|ref(?:erence)?\s*(?:id|no\.?|#)?|awb\s*(?:no\.?|#)?|tracking\s*(?:no\.?|number|#)?|shipment\s*(?:id|no\.?|#))\s*[:\-–—#]?\s*([A-Z0-9][A-Z0-9\-\/]{2,24})/i,
  /#([A-Z0-9\-]{4,18})\b/,
];

export function normalizeNameForComparison(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function cleanCandidateName(raw: string): string {
  let cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s:;\-–—•·|,]+/, '')
    .replace(/[\s:;\-–—•·|,]+$/, '')
    .trim();

  // Strip leading sub-labels like "Name:", "Attn:", "M/s"
  cleaned = cleaned
    .replace(/^(?:name|attn|attention|customer|recipient|receiver)\s*[:\-–—]\s*/i, '')
    .trim();

  // Strip trailing phone numbers, emails, pincodes, or inline metadata
  cleaned = cleaned
    .replace(
      /\b(?:tel|phone|ph\.?|mob\.?|mobile|contact|email|e-mail|gstin|gst|vat|pan|tax\s*id|order|inv|invoice|date|pin|pincode|zip)\s*[:#\-].*$/i,
      ''
    )
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '')
    .replace(/(?:\+?\d[\d\s\-().]{7,}\d)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s:;\-–—|,]+$/, '')
    .trim();

  return cleaned;
}

function isSenderOrSellerLine(line: string): boolean {
  return SENDER_OR_SELLER_LINE_PATTERNS.some((rx) => rx.test(line.trim()));
}

function isLikelyNoiseOrAddress(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 85) return true;
  if (isSenderOrSellerLine(trimmed)) return true;
  if (NOISE_HEADER_PATTERNS.some((rx) => rx.test(trimmed))) return true;
  if (/^\d+$/.test(trimmed)) return true;
  if (/^[\d\s\-/.,:+#$€£¥₹%()]+$/.test(trimmed)) return true;
  if (/@/.test(trimmed) || /^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return true;

  // Street / house / flat / plot address patterns
  if (
    /^(?:flat|house|h\.?\s*no|door|d\.?\s*no|plot|room|shop|floor|block|sector|phase|ward|building|bldg|apt|apartment|suite|unit|po\s*box|p\.o\.)\b/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (
    /^\d{1,5}[A-Za-z\/\-]*\s+[A-Za-z].*\b(st|street|rd|road|ave|avenue|blvd|lane|ln|dr|drive|apt|suite|floor|fl|way|ct|court|plaza|block|sector|plot|nagar|colony|layout|cross|main|marg|vihar|enclave|park|towers?|residency|heights)\b/i.test(
      trimmed
    )
  ) {
    return true;
  }
  // City, State ZIP / Indian 6-digit pincode line
  if (/^[A-Za-z\s]+,\s*[A-Z]{2}\s+\d{5}/.test(trimmed)) return true;
  if (/\b\d{6}\b/.test(trimmed) && /,/.test(trimmed)) return true;
  // Date string
  if (
    /^(?:\d{1,4}[\-/]\d{1,2}[\-/]\d{1,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return false;
}

function looksLikeRecipientName(text: string): boolean {
  if (isLikelyNoiseOrAddress(text)) return false;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 6) return false;
  const alphaWords = words.filter((w) => /[A-Za-z\u00C0-\u024F]{2,}/.test(w));
  if (alphaWords.length === 0) return false;
  // Reject strings that look like order codes or mostly digits
  const digitCount = (text.match(/\d/g) || []).length;
  if (digitCount > 2) return false;
  // Reject strings that are just a label header themselves
  if (RECIPIENT_BLOCK_HEADERS.some((h) => h.rx.test(text))) return false;
  return true;
}

export function extractNameFromFilename(fileName: string): string {
  const withoutExt = fileName.replace(/\.pdf$/i, '');
  const cleaned = withoutExt
    .replace(
      /^(?:inv|invoice|order|label|receipt|doc|pdf|slip|shipping|customer|batch|awb|manifest)[_\-\s#\d]*/i,
      ''
    )
    .replace(/[_\-]+/g, ' ')
    .replace(/\b\d{4,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 2) {
    return cleaned
      .split(' ')
      .map((w) => (w.length > 1 ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase()))
      .join(' ');
  }
  return withoutExt.replace(/[_\-]+/g, ' ').trim();
}

export function extractSecondaryReference(rawText: string, fileName: string): string {
  for (const pattern of ORDER_REF_PATTERNS) {
    const match = rawText.match(pattern);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  const fileMatch = fileName.match(/((?:INV|ORD|REF|PKG|PO|SO|AWB)[-_]?\d{2,12})/i);
  if (fileMatch) return fileMatch[1].toUpperCase();
  return '';
}

/**
 * Finds candidate lines directly underneath a header block (using spatial X/Y coordinates
 * when available so 2-column shipping labels pick the line inside the Ship To column
 * instead of jumping to the Ship From column!).
 */
function findLinesBelowHeader(
  lines: ExtractedLineCandidate[],
  headerIndex: number
): ExtractedLineCandidate[] {
  const header = lines[headerIndex];
  const hasCoords = typeof header.x === 'number' && typeof header.y === 'number';

  if (hasCoords) {
    const hx = header.x!;
    const hy = header.y!;
    const samePageBelow = lines
      .filter((l, idx) => {
        if (idx === headerIndex || l.page !== header.page) return false;
        if (typeof l.x !== 'number' || typeof l.y !== 'number') return false;
        const dy = hy - l.y; // Positive means visually below header in PDF coordinates
        const dx = Math.abs(l.x - hx);
        return dy > 2 && dy <= 95 && dx <= 110;
      })
      .sort((a, b) => {
        // Prioritize closest directly below
        const dyA = hy - (a.y ?? 0);
        const dyB = hy - (b.y ?? 0);
        return dyA - dyB;
      });

    if (samePageBelow.length > 0) {
      return samePageBelow.slice(0, 4);
    }
  }

  return lines.slice(headerIndex + 1, headerIndex + 5);
}

export interface NameExtractionOutcome {
  customerName: string;
  secondaryText: string;
  confidence: 'high' | 'medium' | 'low';
  usedFilenameFallback: boolean;
  matchedRule: string;
}

export function extractUniqueNameFromLines(
  candidates: ExtractedLineCandidate[],
  rawText: string,
  fileName: string,
  strategy: ExtractionStrategy = 'smart-auto',
  customKeyword = ''
): NameExtractionOutcome {
  const secondaryText = extractSecondaryReference(rawText, fileName);
  const lines = candidates
    .map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }))
    .filter((c) => c.text.length > 0);

  if (strategy === 'filename') {
    return {
      customerName: extractNameFromFilename(fileName),
      secondaryText,
      confidence: 'medium',
      usedFilenameFallback: true,
      matchedRule: 'Filename rule',
    };
  }

  if (lines.length === 0) {
    return {
      customerName: '',
      secondaryText,
      confidence: 'low',
      usedFilenameFallback: false,
      matchedRule: 'No text found',
    };
  }

  // Custom user-provided keyword mode (e.g. "Deliver To", "Party Name", "Receiver")
  if (strategy === 'custom-keyword' && customKeyword.trim().length > 0) {
    const escaped = customKeyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const inlineRx = new RegExp(`${escaped}\\s*[:\\-–—]?\\s*(.+)`, 'i');
    const headerRx = new RegExp(`${escaped}\\s*[:\\-–—]?\\s*$`, 'i');

    for (let i = 0; i < lines.length; i++) {
      const text = lines[i].text;
      if (headerRx.test(text)) {
        const below = findLinesBelowHeader(lines, i);
        for (const cand of below) {
          const cleaned = cleanCandidateName(cand.text);
          if (cleaned.length >= 2 && !isLikelyNoiseOrAddress(cleaned)) {
            return {
              customerName: cleaned,
              secondaryText,
              confidence: 'high',
              usedFilenameFallback: false,
              matchedRule: `Below "${customKeyword.trim()}"`,
            };
          }
        }
      }
      const m = text.match(inlineRx);
      if (m && m[1]) {
        const cleaned = cleanCandidateName(m[1]);
        if (cleaned.length >= 2) {
          return {
            customerName: cleaned,
            secondaryText,
            confidence: 'high',
            usedFilenameFallback: false,
            matchedRule: `After "${customKeyword.trim()}"`,
          };
        }
      }
    }

    return {
      customerName: '',
      secondaryText,
      confidence: 'low',
      usedFilenameFallback: false,
      matchedRule: `Keyword "${customKeyword.trim()}" not found`,
    };
  }

  if (strategy === 'first-line') {
    const firstValid = lines.find((l) => !isLikelyNoiseOrAddress(l.text)) || lines[0];
    return {
      customerName: cleanCandidateName(firstValid.text),
      secondaryText,
      confidence: 'medium',
      usedFilenameFallback: false,
      matchedRule: 'First valid line',
    };
  }

  if (strategy === 'largest-heading') {
    const sorted = [...lines]
      .filter((l) => looksLikeRecipientName(cleanCandidateName(l.text)))
      .sort((a, b) => b.fontSize - a.fontSize);
    if (sorted.length > 0) {
      return {
        customerName: cleanCandidateName(sorted[0].text),
        secondaryText,
        confidence: 'medium',
        usedFilenameFallback: false,
        matchedRule: 'Largest heading',
      };
    }
  }

  // Track which lines sit inside a "From / Seller / Return Address" zone so we skip them
  const senderZoneIndices = new Set<number>();
  lines.forEach((line, idx) => {
    if (isSenderOrSellerLine(line.text)) {
      senderZoneIndices.add(idx);
      const belowSender = findLinesBelowHeader(lines, idx);
      belowSender.slice(0, 3).forEach((b) => {
        const bIdx = lines.indexOf(b);
        if (bIdx >= 0 && !RECIPIENT_BLOCK_HEADERS.some((h) => h.rx.test(b.text))) {
          senderZoneIndices.add(bIdx);
        }
      });
    }
  });

  // PRIORITY 1: Explicit recipient block headers ("Deliver To", "Ship To", "Recipient", "To:", "Bill To")
  // Check in strict priority order (Deliver/Ship To before To before Bill To)
  const blockMatches: { priority: number; ruleName: string; name: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text;
    if (isSenderOrSellerLine(text)) continue;

    for (const blockDef of RECIPIENT_BLOCK_HEADERS) {
      if (blockDef.rx.test(text)) {
        const below = findLinesBelowHeader(lines, i);
        for (const cand of below) {
          if (isSenderOrSellerLine(cand.text)) break;
          const cleaned = cleanCandidateName(cand.text);
          if (cleaned.length >= 2 && looksLikeRecipientName(cleaned)) {
            blockMatches.push({
              priority: blockDef.priority,
              ruleName: blockDef.name,
              name: cleaned,
            });
            break;
          }
        }
      }
    }
  }

  // PRIORITY 2: Inline recipient fields ("Customer Name: ...", "Deliver To: ...", "Recipient: ...")
  const inlineMatches: { priority: number; ruleName: string; name: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text;
    if (isSenderOrSellerLine(text)) continue;

    for (let rIdx = 0; rIdx < RECIPIENT_INLINE_HIGH.length; rIdx++) {
      const rule = RECIPIENT_INLINE_HIGH[rIdx];
      const m = text.match(rule.rx);
      if (m && m[1]) {
        const cleaned = cleanCandidateName(m[1]);
        if (cleaned.length >= 2 && looksLikeRecipientName(cleaned)) {
          inlineMatches.push({
            priority: rIdx + 1,
            ruleName: rule.name,
            name: cleaned,
          });
          break;
        }
      }
    }
  }

  // Merge inline + block matches, preferring highest priority (Deliver/Ship To & Recipient Name first)
  const combinedMatches = [...inlineMatches, ...blockMatches].sort(
    (a, b) => a.priority - b.priority
  );
  if (combinedMatches.length > 0) {
    return {
      customerName: combinedMatches[0].name,
      secondaryText,
      confidence: 'high',
      usedFilenameFallback: false,
      matchedRule: combinedMatches[0].ruleName,
    };
  }

  if (strategy === 'recipient-block') {
    return {
      customerName: '',
      secondaryText,
      confidence: 'low',
      usedFilenameFallback: false,
      matchedRule: 'No recipient label found',
    };
  }

  // PRIORITY 3: Person-name candidates outside Sender/Seller zones
  const nonSenderCandidates = lines
    .map((c, idx) => ({ ...c, cleaned: cleanCandidateName(c.text), idx }))
    .filter((c) => !senderZoneIndices.has(c.idx) && looksLikeRecipientName(c.cleaned));

  // Prefer 2–4 word Title Case or ALL-CAPS person names (excluding corporate suffixes like Pvt Ltd / LLC)
  const personMatch = nonSenderCandidates.find((c) => {
    if (/\b(?:pvt|ltd|limited|llc|inc|corp|enterprises|traders|solutions|services|logistics|store|mart|shop|company|co\.)\b/i.test(c.cleaned)) {
      return false;
    }
    const words = c.cleaned.split(/\s+/);
    if (words.length < 2 || words.length > 4) return false;
    const isTitleCase = words.every((w) => /^[A-Z\u00C0-\u024F][a-zA-Z\u00C0-\u024F'.\-]*$/.test(w));
    const isUpperName = words.every((w) => /^[A-Z\u00C0-\u024F'.\-]{2,}$/.test(w));
    return isTitleCase || isUpperName;
  });

  if (personMatch) {
    return {
      customerName: personMatch.cleaned,
      secondaryText,
      confidence: 'medium',
      usedFilenameFallback: false,
      matchedRule: 'Detected person name',
    };
  }

  const largestValid = [...nonSenderCandidates].sort((a, b) => b.fontSize - a.fontSize)[0];
  if (largestValid) {
    return {
      customerName: largestValid.cleaned,
      secondaryText,
      confidence: 'medium',
      usedFilenameFallback: false,
      matchedRule: 'Prominent text line',
    };
  }

  // Final fallback to filename
  const fromFile = extractNameFromFilename(fileName);
  return {
    customerName: fromFile,
    secondaryText,
    confidence: 'low',
    usedFilenameFallback: true,
    matchedRule: 'Filename fallback',
  };
}

export interface DuplicateSummary {
  duplicateGroups: Map<string, string[]>;
  duplicateRecordIds: Set<string>;
  duplicateGroupCount: number;
  duplicateExtraCount: number;
}

export function detectDuplicateNames(records: LabelRecord[]): DuplicateSummary {
  const groups = new Map<string, string[]>();

  for (const record of records) {
    const norm = normalizeNameForComparison(record.customerName);
    if (!norm) continue;
    const list = groups.get(norm) || [];
    list.push(record.id);
    groups.set(norm, list);
  }

  const duplicateGroups = new Map<string, string[]>();
  const duplicateRecordIds = new Set<string>();
  let duplicateExtraCount = 0;

  for (const [key, ids] of groups.entries()) {
    if (ids.length > 1) {
      duplicateGroups.set(key, ids);
      ids.forEach((id) => duplicateRecordIds.add(id));
      duplicateExtraCount += ids.length - 1;
    }
  }

  return {
    duplicateGroups,
    duplicateRecordIds,
    duplicateGroupCount: duplicateGroups.size,
    duplicateExtraCount,
  };
}

const HONORIFIC_PREFIX_RX =
  /^(?:(?:mr|mrs|ms|miss|mx|dr|prof|er|engr|shri|smt|sri|kumari|km|master|mst|m\/s|c\/o|s\/o|d\/o|w\/o|attn|to)\b\.?\s*[:\-–—]?\s*)+/i;

export function stripNameHonorifics(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s:;\-–—•·|,]+/, '')
    .replace(HONORIFIC_PREFIX_RX, '')
    .replace(/^[\s:;\-–—•·|,]+/, '')
    .replace(/[\s:;\-–—•·|,]+$/, '')
    .trim();
}

function titleCaseSubWord(segment: string): string {
  if (!segment) return segment;
  // Single-letter initial like "k." or "k" -> "K." / "K"
  if (/^[A-Za-z]\.?$/.test(segment)) {
    return segment.toUpperCase();
  }
  const hasLower = /[a-z\u00E0-\u024F]/.test(segment);
  const hasUpper = /[A-Z\u00C0-\u022F]/.test(segment);
  // Preserve intentional mixed casing such as McDonald or DeSilva
  if (hasLower && hasUpper && !/^[a-z]/.test(segment)) {
    return segment;
  }
  return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase();
}

function toSmartTitleCaseWord(word: string): string {
  // Handle hyphenated or apostrophe names like O'CONNOR or JEAN-LUC
  return word
    .split(/([\-'])/)
    .map((part) => (part === '-' || part === "'" ? part : titleCaseSubWord(part)))
    .join('');
}

/**
 * Removes shipping honorifics (Mr., Mrs., Dr., Shri, Smt., M/s, C/o), stray
 * punctuation, extra whitespace, and normalizes ALL-CAPS or all-lowercase
 * courier names into clean Title Case.
 */
export function cleanupCustomerName(raw: string): string {
  const withoutTitles = stripNameHonorifics(raw)
    .replace(/\s*\([^)]*\)\s*$/g, (m) => (/\(\d+\)$/.test(m.trim()) ? m : ''))
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutTitles) return raw.trim();

  return withoutTitles
    .split(' ')
    .filter(Boolean)
    .map(toSmartTitleCaseWord)
    .join(' ');
}

/**
 * Extracts a friendly first name for personal thank-you & gift stickers:
 * - Strips titles first ("Mr. Rahul Sharma" -> "Rahul")
 * - Skips leading single-letter initials common in Indian addresses
 *   ("K. Anitha" -> "Anitha", "S. P. Karthik" -> "Karthik")
 */
export function extractFirstName(raw: string): string {
  const withoutTitles = stripNameHonorifics(raw);
  if (!withoutTitles) return raw.trim();

  const tokens = withoutTitles
    .split(/\s+/)
    .map((t) => t.replace(/^[,;:\-]+|[,;:\-]+$/g, ''))
    .filter(Boolean);

  if (tokens.length === 0) return withoutTitles;
  if (tokens.length === 1) return tokens[0].replace(/\.+$/, '') || tokens[0];

  // Skip leading single/double dot-separated initials like "K." or "A.K." if a real word follows
  const isInitialToken = (t: string) => /^(?:[A-Za-z]\.?){1,2}$/.test(t);
  const firstRealWord = tokens.find((t) => !isInitialToken(t) && /[A-Za-z\u00C0-\u024F]{2,}/.test(t));

  const chosen = firstRealWord || tokens[0];
  return chosen.replace(/[.,;:\-]+$/, '') || chosen;
}

export function formatCustomerNameForSticker(
  raw: string,
  formatting?: NameFormattingConfig
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!formatting) return trimmed;

  let result = formatting.cleanAndTitleCase ? cleanupCustomerName(trimmed) : trimmed;
  if (formatting.firstNameOnly) {
    result = extractFirstName(result);
    if (formatting.cleanAndTitleCase) {
      result = toSmartTitleCaseWord(result);
    }
  }
  return result || trimmed;
}

