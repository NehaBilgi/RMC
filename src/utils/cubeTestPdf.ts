export interface CubePdfCubeEntry {
  cubeMark?: string;
  cubeWeightKg?: number;
  failureLoadKn?: number;
  compStrengthMpa?: number;
  photoBefore?: string;
  photoAfter?: string;
  videoUrl?: string;
}

export interface CubePdfInput {
  companyName: string;
  companyAddress: string;
  companyPhones: string[];
  siteKey: string;
  structureElement?: string;
  mixGrade: string;
  cubeSizeArea?: string;
  castingDate?: string;
  testDate: string;
  ageDays?: number;
  cubes: CubePdfCubeEntry[];
  averageStrengthMpa?: number | null;
  remarks?: string;
  testedBy?: string;
  checkedBy?: string;
  approvedBy?: string;
}

interface JpegAsset {
  bytes: Uint8Array;
  width: number;
  height: number;
}

interface PdfLinkRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  uri: string;
}

interface PdfPageData {
  ops: string[];
  links: PdfLinkRect[];
  images: { name: string; asset: JpegAsset }[];
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 34;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const BOTTOM_MARGIN = 44;

const toWinAnsiBytes = (input: string): Uint8Array => {
  const cleaned = String(input || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/₹/g, 'Rs. ')
    .replace(/▶/g, '>>')
    .replace(/✓/g, 'OK')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=');

  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const code = cleaned.charCodeAt(i);
    if (code === 0x2022) out.push(0x95); // bullet
    else if (code === 0x2013) out.push(0x96); // en dash
    else if (code === 0x2014) out.push(0x97); // em dash
    else if (code === 0x2018 || code === 0x2019) out.push(0x27);
    else if (code === 0x201c || code === 0x201d) out.push(0x22);
    else if (code >= 0x20 && code <= 0xff) out.push(code);
    else out.push(0x20);
  }
  return new Uint8Array(out);
};

const pdfLiteralString = (text: string): string => {
  const bytes = toWinAnsiBytes(text);
  let out = '(';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x28 || b === 0x29 || b === 0x5c) {
      out += '\\' + String.fromCharCode(b);
    } else if (b < 0x20 || b > 0x7e) {
      out += '\\' + b.toString(8).padStart(3, '0');
    } else {
      out += String.fromCharCode(b);
    }
  }
  out += ')';
  return out;
};

const pdfAsciiUri = (uri: string): string => {
  let out = '(';
  for (let i = 0; i < uri.length; i++) {
    const c = uri.charAt(i);
    const code = uri.charCodeAt(i);
    if (c === '(' || c === ')' || c === '\\') out += '\\' + c;
    else if (code >= 0x20 && code <= 0x7e) out += c;
  }
  out += ')';
  return out;
};

const estimateTextWidth = (text: string, fontSize: number, bold = false): number => {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if ('iIl1.,!|:;\'" '.includes(ch)) units += 0.28;
    else if ('mwMW@#%&'.includes(ch)) units += 0.82;
    else if (ch >= 'A' && ch <= 'Z') units += 0.66;
    else units += 0.54;
  }
  return units * fontSize * (bold ? 1.06 : 1.0);
};

const wrapLines = (text: string, maxWidth: number, fontSize: number, bold = false, breakAny = false): string[] => {
  const str = String(text || '').trim();
  if (!str) return [''];

  if (breakAny) {
    const lines: string[] = [];
    let current = '';
    for (let i = 0; i < str.length; i++) {
      const next = current + str.charAt(i);
      if (estimateTextWidth(next, fontSize, bold) > maxWidth && current.length > 0) {
        lines.push(current);
        current = str.charAt(i);
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  const words = str.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (estimateTextWidth(w, fontSize, bold) > maxWidth) {
        const sub = wrapLines(w, maxWidth, fontSize, bold, true);
        lines.push(...sub.slice(0, -1));
        current = sub[sub.length - 1] || '';
      } else {
        current = w;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
};

const normalizeImageToJpeg = (src: string): Promise<JpegAsset | null> =>
  new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const maxDim = 1000;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 400) * scale));
        const h = Math.max(1, Math.round((img.height || 300) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        const base64 = dataUrl.split(',')[1] || '';
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        resolve({ bytes, width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });

const fmtDate = (dateStr?: string): string => {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-');
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateStr;
};

export async function generateCubeTestPdfBlob(input: CubePdfInput): Promise<Blob> {
  const cubes = input.cubes.length > 0 ? input.cubes : [{}];
  const cubeMedia: { before: JpegAsset | null; after: JpegAsset | null }[] = await Promise.all(
    cubes.map(async (c) => ({
      before: c.photoBefore ? await normalizeImageToJpeg(c.photoBefore) : null,
      after: c.photoAfter ? await normalizeImageToJpeg(c.photoAfter) : null
    }))
  );

  const pages: PdfPageData[] = [];
  let page: PdfPageData = { ops: [], links: [], images: [] };
  pages.push(page);
  let cursorTop = 34;

  const yPdf = (top: number) => PAGE_H - top;

  const drawText = (
    text: string,
    x: number,
    topBaseline: number,
    size: number,
    opts?: { bold?: boolean; color?: string; align?: 'left' | 'center' | 'right'; width?: number }
  ) => {
    const bold = Boolean(opts?.bold);
    const font = bold ? '/F2' : '/F1';
    const color = opts?.color || '0.06 0.09 0.16';
    let drawX = x;
    if (opts?.align && opts.width) {
      const tw = estimateTextWidth(text, size, bold);
      if (opts.align === 'center') drawX = x + Math.max(0, (opts.width - tw) / 2);
      else if (opts.align === 'right') drawX = x + Math.max(0, opts.width - tw);
    }
    page.ops.push(`BT ${font} ${size} Tf ${color} rg ${drawX.toFixed(2)} ${yPdf(topBaseline).toFixed(2)} Td ${pdfLiteralString(text)} Tj ET`);
  };

  const drawRect = (
    x: number,
    top: number,
    w: number,
    h: number,
    opts?: { fill?: string; stroke?: string; lineWidth?: number; dashed?: boolean }
  ) => {
    page.ops.push('q');
    if (opts?.lineWidth) page.ops.push(`${opts.lineWidth} w`);
    else page.ops.push('0.7 w');
    if (opts?.dashed) page.ops.push('[3 2] 0 d');
    if (opts?.fill) page.ops.push(`${opts.fill} rg`);
    if (opts?.stroke) page.ops.push(`${opts.stroke} RG`);
    const rectCmd = `${x.toFixed(2)} ${yPdf(top + h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`;
    if (opts?.fill && opts?.stroke) page.ops.push(`${rectCmd} B`);
    else if (opts?.fill) page.ops.push(`${rectCmd} f`);
    else page.ops.push(`${rectCmd} S`);
    page.ops.push('Q');
  };

  const drawLine = (x1: number, top1: number, x2: number, top2: number, stroke = '0.06 0.09 0.16', lw = 0.8) => {
    page.ops.push(`q ${lw} w ${stroke} RG ${x1.toFixed(2)} ${yPdf(top1).toFixed(2)} m ${x2.toFixed(2)} ${yPdf(top2).toFixed(2)} l S Q`);
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorTop + neededHeight > PAGE_H - BOTTOM_MARGIN) {
      page = { ops: [], links: [], images: [] };
      pages.push(page);
      cursorTop = 34;
    }
  };

  // Header
  drawText(input.companyName || 'BILGI BUILDCON RMC', MARGIN_X, cursorTop + 14, 15, { bold: true });
  drawText(`Date: ${fmtDate(input.testDate)}`, MARGIN_X, cursorTop + 12, 9.5, {
    bold: true,
    align: 'right',
    width: CONTENT_W
  });
  cursorTop += 24;

  if (input.companyAddress) {
    const addrLines = wrapLines(input.companyAddress, CONTENT_W - 90, 8.5, true);
    addrLines.forEach((line) => {
      drawText(line, MARGIN_X, cursorTop + 4, 8.5, { bold: true });
      cursorTop += 11;
    });
  }
  if (input.companyPhones.length > 0) {
    drawText(`Tel: ${input.companyPhones.join(' / ')}`, MARGIN_X, cursorTop + 4, 8.5, { bold: true });
    cursorTop += 11;
  }
  drawText(
    'Quality Control & Testing Laboratory • Concrete Cube Compressive Strength Register (IS: 516 & IS: 456:2000)',
    MARGIN_X,
    cursorTop + 4,
    8.5,
    { color: '0.2 0.25 0.33' }
  );
  cursorTop += 12;
  drawLine(MARGIN_X, cursorTop, MARGIN_X + CONTENT_W, cursorTop, '0.06 0.09 0.16', 1.6);
  cursorTop += 12;

  // Info Grid Table
  const infoRowH = 20;
  const colWidthsInfo = [100, CONTENT_W / 2 - 100, 105, CONTENT_W / 2 - 105];
  const infoRows = [
