import type { OptionLabel } from '../types/study';
import type { AnswerKeyEntry } from './answerKeyMerge';

const LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

/**
 * Returns a normalized 6-hex standout color string (e.g. "FF0000") if the color
 * is visually distinct from black / dark-gray / auto; otherwise returns null.
 */
function normalizeStandoutColor(rawVal?: string): string | null {
  if (!rawVal) return null;
  const clean = rawVal.trim().replace(/^#/, '').toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  // Ignore black, near-black, pure white, and neutral dark/medium grays
  if (r < 60 && g < 60 && b < 60) return null;
  if (r > 240 && g > 240 && b > 240) return null;
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  if (spread < 28) return null;
  return clean;
}

function normalizeHighlight(rawVal?: string): string | null {
  if (!rawVal) return null;
  const clean = rawVal.trim().toLowerCase();
  if (!clean || clean === 'none' || clean === 'auto' || clean === 'white' || clean === 'ffffff') {
    return null;
  }
  return clean;
}

interface XmlRunSpan {
  start: number;
  end: number;
  color: string | null;
  highlight: string | null;
}

interface ParsedParagraph {
  text: string;
  spans: XmlRunSpan[];
}

function parseWordParagraph(pXml: string): ParsedParagraph {
  const spans: XmlRunSpan[] = [];
  let text = '';

  const runRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = runRe.exec(pXml)) !== null) {
    const runInner = rm[1];
    const rPrMatch = runInner.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i);
    const rPr = rPrMatch ? rPrMatch[1] : '';

    const colorMatch = rPr.match(/<w:color\b[^>]*w:val="([^"]+)"/i);
    const hlMatch = rPr.match(/<w:highlight\b[^>]*w:val="([^"]+)"/i);
    const shdMatch = rPr.match(/<w:shd\b[^>]*w:fill="([^"]+)"/i);

    const color = normalizeStandoutColor(colorMatch?.[1]);
    const highlight =
      normalizeHighlight(hlMatch?.[1]) ?? normalizeHighlight(shdMatch?.[1]);

    // Extract text nodes, tabs, and breaks inside this run in order
    let runText = '';
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(runInner)) !== null) {
      if (tm[1] !== undefined) {
        runText += decodeXmlEntities(tm[1]);
      } else if (tm[0].toLowerCase().startsWith('<w:tab')) {
        runText += '   ';
      } else {
        runText += '\n';
      }
    }

    if (!runText) continue;
    const start = text.length;
    text += runText;
    spans.push({ start, end: text.length, color, highlight });
  }

  return { text, spans };
}

function getStyleAtRange(
  spans: XmlRunSpan[],
  from: number,
  to: number
): { color: string | null; highlight: string | null } {
  let foundColor: string | null = null;
  let foundHighlight: string | null = null;
  for (const sp of spans) {
    if (sp.end <= from || sp.start >= to) continue;
    if (!foundColor && sp.color) foundColor = sp.color;
    if (!foundHighlight && sp.highlight) foundHighlight = sp.highlight;
    if (foundColor && foundHighlight) break;
  }
  return { color: foundColor, highlight: foundHighlight };
}

const STOP_SECTION_RE =
  /^(?:HẾT|[-=─━\s]*HẾT[-=─━\s]*|[-=─━\s]*THE\s+END[-=─━\s]*|BẢNG\s+ĐÁP\s+ÁN(?:\s+\w+)*|ĐÁP\s+ÁN(?:\s+(?:CHÍNH\s+THỨC|THAM\s+KHẢO|ĐỀ\s+THI|VÀ\s+LỜI\s+GIẢI))?|ANSWER\s+KEY)\s*[:\-]?$/i;

const QUESTION_START_RE =
  /^\s*(?:(?:Câu|Bài|Question)\s+(\d{1,3})\b|(\d{1,3})\s*[\.\)]\s+\S)/i;

/**
 * Inspects raw `word/document.xml` from a `.docx` file to detect MCQ options marked
 * uniquely with standout text color (e.g. red `#FF0000` / `#C00000` in Azota, McMix,
 * VietJack, ToanMath) or Word highlight/shading.
 *
 * Uses strict majority/uniqueness filtering so decorative coloring applied to all
 * 4 options (e.g. all A/B/C/D labels in blue) never causes false positives.
 */
export function extractColoredMcqAnswersFromXml(xml: string): AnswerKeyEntry[] {
  // Remove answer-key tables at the end or non-question tables? Keep tables only if they
  // contain explicit question headers; strip pure answer-key tables after STOP_SECTION_RE.
  const paragraphs: ParsedParagraph[] = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(xml)) !== null) {
    const parsed = parseWordParagraph(pm[1]);
    const trimmed = parsed.text.trim();
    if (!trimmed) continue;
    if (STOP_SECTION_RE.test(trimmed)) break;
    paragraphs.push(parsed);
  }

  // Group paragraphs by question boundaries
  const groups: ParsedParagraph[][] = [];
  let currentGroup: ParsedParagraph[] | null = null;
  let hasExplicitKeyword = paragraphs.some((p) =>
    /^\s*(?:Câu|Bài|Question)\s+\d{1,3}\b/i.test(p.text)
  );

  for (const p of paragraphs) {
    const isStart = hasExplicitKeyword
      ? /^\s*(?:Câu|Bài|Question)\s+\d{1,3}\b/i.test(p.text)
      : QUESTION_START_RE.test(p.text);
    if (isStart) {
      currentGroup = [p];
      groups.push(currentGroup);
    } else if (currentGroup) {
      currentGroup.push(p);
    }
  }

  const results: AnswerKeyEntry[] = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    const detected = new Map<
      OptionLabel,
      { color: string | null; highlight: string | null }
    >();

    for (const p of group) {
      const markerRe = /(?:^|[ \t])([ABCD])\s*[.):-][ \t]+/g;
      const hits: Array<{ label: OptionLabel; index: number; bodyStart: number }> = [];
      let m: RegExpExecArray | null;
      while ((m = markerRe.exec(p.text)) !== null) {
        const label = m[1] as OptionLabel;
        const labelOffset = m.index + (m[0].indexOf(label));
        const validOrder =
          label === 'A' ||
          (label === 'B' && (detected.has('A') || hits.some((h) => h.label === 'A'))) ||
          (label === 'C' && (detected.has('B') || hits.some((h) => h.label === 'B'))) ||
          (label === 'D' && (detected.has('C') || hits.some((h) => h.label === 'C')));
        if (!validOrder || detected.has(label) || hits.some((h) => h.label === label)) {
          continue;
        }
        hits.push({
          label,
          index: labelOffset,
          bodyStart: m.index + m[0].length,
        });
      }

      for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        const nextHitStart = hits[i + 1]?.index ?? p.text.length;
        // Sample the marker letter AND the option body right after it
        const markerStyle = getStyleAtRange(p.spans, hit.index, hit.index + 2);
        const bodyStyle = getStyleAtRange(
          p.spans,
          hit.bodyStart,
          Math.min(nextHitStart, hit.bodyStart + 40)
        );
        detected.set(hit.label, {
          color: markerStyle.color ?? bodyStyle.color,
          highlight: markerStyle.highlight ?? bodyStyle.highlight,
        });
      }
    }

    if (detected.size < 2) continue;

    // 1. Unique highlight / shading check
    const highlightedLabels = LABELS.filter((lbl) => detected.get(lbl)?.highlight);
    if (highlightedLabels.length === 1) {
      results.push({ number: gIdx + 1, correctOption: highlightedLabels[0] });
      continue;
    }

    // 2. Unique standout color check (handles both default+1-red and all-blue+1-red)
    const colorCounts = new Map<string, OptionLabel[]>();
    for (const lbl of LABELS) {
      const info = detected.get(lbl);
      if (!info) continue;
      const key = info.color ?? '__default__';
      const arr = colorCounts.get(key) ?? [];
      arr.push(lbl);
      colorCounts.set(key, arr);
    }

    const uniqueStandoutCandidates: OptionLabel[] = [];
    for (const [colorKey, labels] of colorCounts.entries()) {
      if (colorKey !== '__default__' && labels.length === 1) {
        uniqueStandoutCandidates.push(labels[0]);
      }
    }
    if (uniqueStandoutCandidates.length === 1) {
      results.push({ number: gIdx + 1, correctOption: uniqueStandoutCandidates[0] });
    }
  }

  return results;
}

/**
 * Zero-dependency ZIP Central Directory extractor for `word/document.xml` inside `.docx`.
 * Works natively in modern browsers and Node.js 18+ via `DecompressionStream('deflate-raw')`.
 */
export async function extractDocxXmlFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<string | null> {
  try {
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 22) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Locate End of Central Directory record (0x06054b50)
    const minEocd = Math.max(0, bytes.length - 65557);
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= minEocd; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return null;

    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');

    let pos = cdOffset;
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize);
    while (pos + 46 <= cdEnd) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const compression = view.getUint16(pos + 10, true);
      const compressedSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localHeaderOffset = view.getUint32(pos + 42, true);
      const entryName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

      if (entryName === 'word/document.xml') {
        if (localHeaderOffset + 30 > bytes.length) return null;
        if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) return null;
        const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        if (dataStart + compressedSize > bytes.length) return null;
        const compressed = bytes.subarray(dataStart, dataStart + compressedSize);

        if (compression === 0) {
          return decoder.decode(compressed);
        }
        if (compression === 8 && typeof DecompressionStream !== 'undefined') {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          void writer.write(compressed);
          void writer.close();
          return await new Response(ds.readable).text();
        }
        return null;
      }

      pos += 46 + nameLen + extraLen + commentLen;
    }
    return null;
  } catch {
    return null;
  }
}

export async function extractColoredMcqAnswersFromDocx(
  arrayBuffer: ArrayBuffer
): Promise<AnswerKeyEntry[]> {
  const xml = await extractDocxXmlFromBuffer(arrayBuffer);
  if (!xml) return [];
  return extractColoredMcqAnswersFromXml(xml);
}
