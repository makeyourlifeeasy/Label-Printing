export type LabelShape = 'rectangle' | 'round';

export type PaperPresetId =
  | '100x150'
  | '100x100'
  | '100x50'
  | '75x50'
  | '60x40'
  | '50x50'
  | '50x50-round'
  | '40x40-round'
  | '60x60-round'
  | '50x30'
  | '50x25'
  | 'custom';

export interface PaperPreset {
  id: PaperPresetId;
  name: string;
  widthMm: number;
  heightMm: number;
  shape: LabelShape;
  description: string;
  popular?: boolean;
}

export interface PrinterConfig {
  printerModel: '4B-2054N';
  dpi: 203;
  presetId: PaperPresetId;
  shape: LabelShape;
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  density: number; // 1 to 15 (4B-2054N thermal darkness)
  scalePercent: number; // 50 to 150
  offsetXmm: number; // -10 to +10 calibration
  offsetYmm: number; // -10 to +10 calibration
  gapMm: number; // Label gap for TSPL (typically 2-3mm)
  showMarginGuides: boolean;
}

export type TemplateFontFamily =
  | 'baloo'
  | 'rounded'
  | 'caveat'
  | 'pacifico'
  | 'quicksand'
  | 'sans'
  | 'condensed'
  | 'mono';
export type TextAlign = 'left' | 'center' | 'right';
export type VerticalAlign = 'top' | 'center' | 'bottom';
export type FontWeightOption = 400 | 600 | 700 | 800;

export type TemplateImagePosition = 'top' | 'bottom' | 'left' | 'background' | 'free';
export type TemplateImageColorMode = 'bw-high-contrast' | 'grayscale' | 'original';

export interface TemplateImageConfig {
  dataUrl: string;
  fileName: string;
  widthMm: number;
  heightMm: number;
  lockAspectRatio: boolean;
  aspectRatio: number; // naturalWidth / naturalHeight
  position: TemplateImagePosition;
  align: TextAlign;
  offsetXmm: number;
  offsetYmm: number;
  colorMode: TemplateImageColorMode;
  opacity: number; // 0.1 to 1
}

export type TemplateCategory = 'thank-you' | 'christmas' | 'god' | 'office' | 'custom';

export type StickerBorderStyle =
  | 'none'
  | 'solid'
  | 'double'
  | 'thick-thin'
  | 'dashed'
  | 'dotted'
  | 'scalloped'
  | 'stars'
  | 'corner-ornate';

export interface LabelTemplate {
  id: string;
  name: string;
  description: string;
  category?: TemplateCategory;
  isCustom?: boolean;
  layout: 'bold-recipient' | 'shipping-dispatch' | 'compact-badge' | 'order-tag' | 'round-sticker' | 'minimal';
  headerText: string;
  showHeader: boolean;
  namePrefix: string;
  nameSuffix: string;
  footerText: string;
  showFooter: boolean;
  showSecondaryText: boolean;
  showSequenceNumber: boolean;
  showDate: boolean;
  showBarcode: boolean;
  showBorder: boolean;
  borderStyle?: StickerBorderStyle;
  borderThicknessMm: number;
  fontFamily: TemplateFontFamily;
  nameFontSizePt: number;
  autoFitText: boolean;
  nameFontWeight: FontWeightOption;
  headerFontSizePt: number;
  footerFontSizePt: number;
  uppercaseName: boolean;
  textAlign: TextAlign;
  verticalAlign: VerticalAlign;
  lineHeight: number;
  letterSpacingEm: number;
  contentPaddingMm: number;
  offsetXmm: number;
  offsetYmm: number;
  image?: TemplateImageConfig | null;
}

export type ExtractionMethod = 'pdf-text' | 'ocr' | 'filename-fallback' | 'manual' | 'spreadsheet';
export type RecordStatus = 'ready' | 'needs-review' | 'scanned-ocr' | 'error';
export type PrintStatus = 'pending' | 'printing' | 'printed' | 'error';

export interface ExtractedLineCandidate {
  text: string;
  fontSize: number;
  page: number;
  x?: number;
  y?: number;
}

export interface LabelRecord {
  id: string;
  sequenceNumber: number; // 1-based original order
  sourceType: 'pdf' | 'manual' | 'csv' | 'excel';
  sourceFileName: string;
  fileSizeBytes?: number;
  customerName: string;
  secondaryText: string; // e.g. order ID, ref, or note
  customFooterOverride?: string;
  rawExtractedText: string;
  lineCandidates: ExtractedLineCandidate[];
  extractionMethod: ExtractionMethod;
  matchedRule?: string;
  confidence: 'high' | 'medium' | 'low';
  status: RecordStatus;
  errorMessage?: string;
  previewImageDataUrl?: string;
  selected: boolean;
  printStatus: PrintStatus;
  printedAt?: string;
  createdAt: string;
}

export type ExtractionStrategy =
  | 'smart-auto'
  | 'recipient-block'
  | 'custom-keyword'
  | 'largest-heading'
  | 'first-line'
  | 'filename';

export interface NameFormattingConfig {
  firstNameOnly: boolean;
  cleanAndTitleCase: boolean;
}

export type WorkspaceSection = 'printer' | 'templates' | 'import' | 'preview';

export interface PrintJobSummary {
  totalQueued: number;
  completed: number;
  status: 'idle' | 'preparing' | 'printing' | 'confirming' | 'sandbox-blocked' | 'completed' | 'error';
  recordIds: string[];
  startedAt?: string;
  errorMessage?: string;
  pdfBlobUrl?: string;
  pdfFileName?: string;
}
