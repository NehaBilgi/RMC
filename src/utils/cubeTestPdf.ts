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
    ['Client / Project', input.siteKey || '-', 'Structure / Element', input.structureElement || '-'],
    ['Grade (M)', input.mixGrade || '-', 'Cube Size / Area', input.cubeSizeArea || '150 x 150 x 150 mm (22,500 mm²)']
  ];
  infoRows.forEach((row) => {
    let x = MARGIN_X;
    row.forEach((cell, idx) => {
      const w = colWidthsInfo[idx];
      const isLabel = idx === 0 || idx === 2;
      drawRect(x, cursorTop, w, infoRowH, {
        fill: isLabel ? '0.945 0.96 0.976' : '1 1 1',
        stroke: '0.2 0.25 0.33',
        lineWidth: 0.7
      });
      const clipped = wrapLines(cell, w - 10, 8.5, isLabel)[0] || '';
      drawText(clipped, x + 5, cursorTop + 13, 8.5, { bold: isLabel });
      x += w;
    });
    cursorTop += infoRowH;
  });
  cursorTop += 14;

  // Section Title: Readings
  drawRect(MARGIN_X, cursorTop, 3, 12, { fill: '0.06 0.09 0.16' });
  drawText(
    `COMPRESSIVE STRENGTH TEST READING - ${cubes.length > 1 ? `${cubes.length} CUBES` : 'SINGLE CUBE'} (IS: 516)`,
    MARGIN_X + 8,
    cursorTop + 9.5,
    9.5,
    { bold: true }
  );
  cursorTop += 18;

  const rCols = [58, 44, 68, 68, 42, 62, 74, CONTENT_W - (58 + 44 + 68 + 68 + 42 + 62 + 74)];
  const rHeaders = ['CUBE ID', 'GRADE', 'CASTING DATE', 'TEST DATE', 'AGE (D)', 'WT (KG)', 'LOAD (KN)', 'STRENGTH'];
  let rx = MARGIN_X;
  rHeaders.forEach((hdr, i) => {
    drawRect(rx, cursorTop, rCols[i], 22, { fill: '0.06 0.09 0.16', stroke: '0.2 0.25 0.33', lineWidth: 0.7 });
    drawText(hdr, rx + 2, cursorTop + 13.5, 7.2, { bold: true, color: '1 1 1', align: 'center', width: rCols[i] - 4 });
    rx += rCols[i];
  });
  cursorTop += 22;

  cubes.forEach((c, idx) => {
    const strText =
      c.compStrengthMpa !== undefined && c.compStrengthMpa !== null
        ? `${c.compStrengthMpa} N/mm²`
        : 'Pending';
    const vals = [
      c.cubeMark || `C-${idx + 1}`,
      input.mixGrade || '-',
      fmtDate(input.castingDate) || '-',
      fmtDate(input.testDate) || '-',
      String(input.ageDays ?? '-'),
      c.cubeWeightKg !== undefined ? String(c.cubeWeightKg) : '-',
      c.failureLoadKn !== undefined ? String(c.failureLoadKn) : '-',
      strText
    ];
    let cx = MARGIN_X;
    vals.forEach((v, i) => {
      drawRect(cx, cursorTop, rCols[i], 20, { fill: '1 1 1', stroke: '0.2 0.25 0.33', lineWidth: 0.7 });
      drawText(v, cx + 2, cursorTop + 13, 8.2, { bold: i === vals.length - 1, align: 'center', width: rCols[i] - 4 });
      cx += rCols[i];
    });
    cursorTop += 20;
  });

  if (cubes.length > 1) {
    const leftW = CONTENT_W - rCols[rCols.length - 1];
    drawRect(MARGIN_X, cursorTop, leftW, 20, { fill: '0.945 0.96 0.976', stroke: '0.2 0.25 0.33', lineWidth: 0.7 });
    drawText(`Average Compressive Strength (${cubes.length} Cubes):`, MARGIN_X + 6, cursorTop + 13, 8.5, {
      bold: true,
      align: 'right',
      width: leftW - 12
    });
    drawRect(MARGIN_X + leftW, cursorTop, rCols[rCols.length - 1], 20, {
      fill: '0.945 0.96 0.976',
      stroke: '0.2 0.25 0.33',
      lineWidth: 0.7
    });
    drawText(
      input.averageStrengthMpa !== null && input.averageStrengthMpa !== undefined
        ? `${input.averageStrengthMpa} N/mm²`
        : 'Pending',
      MARGIN_X + leftW + 2,
      cursorTop + 13,
      8.5,
      { bold: true, align: 'center', width: rCols[rCols.length - 1] - 4 }
    );
    cursorTop += 20;
  }
  cursorTop += 12;

  // Formula & Standard boxes
  const noteW = (CONTENT_W - 10) / 2;
  drawRect(MARGIN_X, cursorTop, noteW, 38, { fill: '0.972 0.98 0.988', stroke: '0.796 0.835 0.882', lineWidth: 0.7 });
  drawText('Calculation Formula:', MARGIN_X + 8, cursorTop + 12, 8, { bold: true });
  drawText('Compressive Strength (N/mm²) = (Failure Load in kN × 1000) / 22,500 mm²', MARGIN_X + 8, cursorTop + 23, 7.6);

  drawRect(MARGIN_X + noteW + 10, cursorTop, noteW, 38, { fill: '0.972 0.98 0.988', stroke: '0.796 0.835 0.882', lineWidth: 0.7 });
  drawText('Reference Standard:', MARGIN_X + noteW + 18, cursorTop + 12, 8, { bold: true });
  drawText('Tested in accordance with IS: 516 (Methods of Tests for Strength of', MARGIN_X + noteW + 18, cursorTop + 23, 7.6);
  drawText('Concrete) & IS: 456:2000.', MARGIN_X + noteW + 18, cursorTop + 32, 7.6);
  cursorTop += 50;

  // Per-Cube Photos + Native PDF Clickable Video Link
  cubes.forEach((c, idx) => {
    const rawUrl = String(c.videoUrl || '').trim();
    const isHttpVideo = /^https?:\/\//i.test(rawUrl);
    const wrappedUriLines = isHttpVideo ? wrapLines(rawUrl, CONTENT_W - 16, 7.5, false, true) : [];
    const videoBoxH = rawUrl ? (isHttpVideo ? 36 + wrappedUriLines.length * 10 : 26) : 0;
    const blockNeeded = 20 + 185 + (videoBoxH > 0 ? videoBoxH + 10 : 10);

    ensureSpace(blockNeeded);

    drawRect(MARGIN_X, cursorTop, 3, 12, { fill: '0.06 0.09 0.16' });
    drawText(
      `PHOTOGRAPHIC EVIDENCE - CUBE ${idx + 1} (REF / MARK: ${c.cubeMark || `C-${idx + 1}`})`,
      MARGIN_X + 8,
      cursorTop + 9.5,
      9.5,
      { bold: true }
    );
    cursorTop += 18;

    const photoBoxW = (CONTENT_W - 10) / 2;
    const photoBoxH = 180;
    const media = cubeMedia[idx] || { before: null, after: null };

    const drawPhotoSlot = (
      x: number,
      title: string,
      asset: JpegAsset | null,
      placeholder: string
    ) => {
      drawRect(x, cursorTop, photoBoxW, photoBoxH, { fill: '1 1 1', stroke: '0.39 0.45 0.55', lineWidth: 0.8, dashed: true });
      drawText(title, x + 4, cursorTop + 14, 8, { bold: true, color: '0.2 0.25 0.33', align: 'center', width: photoBoxW - 8 });

      if (asset) {
        const imgName = `/Im${pages.length}_${page.images.length + 1}`;
        page.images.push({ name: imgName, asset });
        const maxImgW = photoBoxW - 16;
        const maxImgH = photoBoxH - 28;
        const scale = Math.min(maxImgW / asset.width, maxImgH / asset.height);
        const drawW = asset.width * scale;
        const drawH = asset.height * scale;
        const imgX = x + (photoBoxW - drawW) / 2;
        const imgTop = cursorTop + 21 + (maxImgH - drawH) / 2;
        page.ops.push(
          `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${imgX.toFixed(2)} ${yPdf(imgTop + drawH).toFixed(2)} cm ${imgName} Do Q`
        );
      } else {
        drawText(placeholder, x + 6, cursorTop + 96, 8, { color: '0.58 0.64 0.72', align: 'center', width: photoBoxW - 12 });
      }
    };

    drawPhotoSlot(
      MARGIN_X,
      'PHOTO 1: BEFORE TESTING / CTM PLACEMENT',
      media.before,
      `[Attach Cube ${idx + 1} Photo - Before Test]`
    );
    drawPhotoSlot(
      MARGIN_X + photoBoxW + 10,
      'PHOTO 2: AFTER FAILURE / FRACTURE PATTERN',
      media.after,
      `[Attach Cube ${idx + 1} Photo - After Failure]`
    );
    cursorTop += photoBoxH + 8;

    if (rawUrl) {
      drawRect(MARGIN_X, cursorTop, CONTENT_W, videoBoxH, {
        fill: '0.972 0.98 0.988',
        stroke: '0.796 0.835 0.882',
        lineWidth: 0.7
      });

      if (isHttpVideo) {
        drawText('Testing Video Evidence:', MARGIN_X + 8, cursorTop + 14, 8.5, { bold: true });
        const btnX = MARGIN_X + 114;
        const btnW = 248;
        const btnH = 16;
        const btnTop = cursorTop + 4;
        drawRect(btnX, btnTop, btnW, btnH, {
          fill: '0.01 0.41 0.63',
          stroke: '0.01 0.32 0.50',
          lineWidth: 0.8
        });
        drawText('CLICK HERE TO WATCH TESTING VIDEO ->', btnX + 8, btnTop + 11, 8, {
          bold: true,
          color: '1 1 1',
          align: 'center',
          width: btnW - 16
        });

        let lineTop = cursorTop + 31;
        wrappedUriLines.forEach((uLine, li) => {
          const linePrefix = li === 0 ? 'Video Link: ' : '';
          const startX = MARGIN_X + 8;
          if (linePrefix) {
            drawText(linePrefix, startX, lineTop, 7.5, { color: '0.28 0.33 0.41' });
          }
          const urlX = startX + (linePrefix ? estimateTextWidth(linePrefix, 7.5) : 0);
          const urlW = estimateTextWidth(uLine, 7.5);
          drawText(uLine, urlX, lineTop, 7.5, { color: '0.01 0.41 0.63' });
          drawLine(urlX, lineTop + 1.5, urlX + urlW, lineTop + 1.5, '0.01 0.41 0.63', 0.45);
          lineTop += 10;
        });

        // Make the entire video card & button a clickable PDF URI target (shows hand/click cursor everywhere on it)
        page.links.push({
          x1: MARGIN_X,
          y1: yPdf(cursorTop + videoBoxH),
          x2: MARGIN_X + CONTENT_W,
          y2: yPdf(cursorTop),
          uri: rawUrl
        });
      } else {
        drawText(
          'Testing Video: Stored locally only — update test sheet after cloud upload to embed shareable PDF link.',
          MARGIN_X + 8,
          cursorTop + 16,
          8,
          { color: '0.45 0.3 0.05' }
        );
      }
      cursorTop += videoBoxH + 10;
    } else {
      cursorTop += 6;
    }
  });

  // Remarks + Signatures
  ensureSpace(125);
  const remarkLines = wrapLines(input.remarks || '', CONTENT_W - 16, 8.5);
  const remarksH = Math.max(44, 22 + remarkLines.length * 11);
  drawRect(MARGIN_X, cursorTop, CONTENT_W, remarksH, { fill: '1 1 1', stroke: '0.2 0.25 0.33', lineWidth: 0.7 });
  drawText('Remarks / Curing & Fracture Observations:', MARGIN_X + 8, cursorTop + 13, 8.5, { bold: true });
  remarkLines.forEach((line, i) => {
    drawText(line, MARGIN_X + 8, cursorTop + 25 + i * 11, 8.5);
  });
  cursorTop += remarksH + 34;

  const sigW = CONTENT_W * 0.29;
  const sigGap = (CONTENT_W - sigW * 3) / 2;
  const sigs = [
    ['Tested By', input.testedBy || 'Lab Technician / QC Officer'],
    ['Checked By', input.checkedBy || 'Quality Control Engineer'],
    ['Approved By', input.approvedBy || 'Quality Head / Client Rep.']
  ];
  sigs.forEach(([role, person], i) => {
    const sx = MARGIN_X + i * (sigW + sigGap);
    drawLine(sx, cursorTop, sx + sigW, cursorTop, '0.2 0.25 0.33', 0.8);
    drawText(role, sx, cursorTop + 12, 8.5, { bold: true, align: 'center', width: sigW });
    drawText(person, sx, cursorTop + 23, 8, { align: 'center', width: sigW });
  });

  // Footers across all pages
  pages.forEach((pg, idx) => {
    const fTop = PAGE_H - 30;
    pg.ops.push(`q 0.6 w 0.8 0.84 0.88 RG ${MARGIN_X} ${yPdf(fTop).toFixed(2)} m ${(MARGIN_X + CONTENT_W).toFixed(2)} ${yPdf(fTop).toFixed(2)} l S Q`);
    const leftFooter = `${input.companyName || 'BILGI BUILDCON RMC'} • ${input.companyAddress || ''}`;
    const rightFooter = `IS: 516 / IS: 456:2000 • Page ${idx + 1} of ${pages.length}`;
    pg.ops.push(`BT /F1 7.5 Tf 0.39 0.45 0.55 rg ${MARGIN_X} ${yPdf(fTop + 11).toFixed(2)} Td ${pdfLiteralString(leftFooter)} Tj ET`);
    const rw = estimateTextWidth(rightFooter, 7.5);
    pg.ops.push(`BT /F1 7.5 Tf 0.39 0.45 0.55 rg ${(MARGIN_X + CONTENT_W - rw).toFixed(2)} ${yPdf(fTop + 11).toFixed(2)} Td ${pdfLiteralString(rightFooter)} Tj ET`);
  });

  // Assemble PDF binary
  const encoder = new TextEncoder();
  const objects: Uint8Array[] = [];
  const addObj = (parts: (string | Uint8Array)[]) => {
    const idx = objects.length + 1;
    const rawParts = parts.map((p) => (typeof p === 'string' ? encoder.encode(p) : p));
    const total = rawParts.reduce((s, u) => s + u.length, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const u of rawParts) {
      merged.set(u, offset);
      offset += u.length;
    }
    objects.push(merged);
    return idx;
  };

  const catalogObjId = 1;
  const pagesObjId = 2;
  const fontRegularId = 3;
  const fontBoldId = 4;
  // Reserve 1..4 first
  objects.push(new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0));

  const pageObjIds: number[] = [];
  for (const pg of pages) {
    const xObjectEntries: string[] = [];
    for (const img of pg.images) {
      const imgObjId = addObj([
        `<< /Type /XObject /Subtype /Image /Width ${img.asset.width} /Height ${img.asset.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.asset.bytes.length} >>\nstream\n`,
        img.asset.bytes,
        `\nendstream`
      ]);
      xObjectEntries.push(`${img.name} ${imgObjId} 0 R`);
    }

    const annotIds: number[] = [];
    for (const lnk of pg.links) {
      const annotId = addObj([
        `<< /Type /Annot /Subtype /Link /Rect [${lnk.x1.toFixed(2)} ${lnk.y1.toFixed(2)} ${lnk.x2.toFixed(2)} ${lnk.y2.toFixed(2)}] /Border [0 0 0] /A << /Type /Action /S /URI /URI ${pdfAsciiUri(lnk.uri)} >> >>`
      ]);
      annotIds.push(annotId);
    }

    const contentStream = pg.ops.join('\n');
    const contentBytes = encoder.encode(contentStream);
    const contentObjId = addObj([
      `<< /Length ${contentBytes.length} >>\nstream\n`,
      contentBytes,
      `\nendstream`
    ]);

    const xObjDict = xObjectEntries.length > 0 ? ` /XObject << ${xObjectEntries.join(' ')} >>` : '';
    const annotsDict = annotIds.length > 0 ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(' ')}]` : '';

    const pageId = addObj([
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>${xObjDict} >>${annotsDict} /Contents ${contentObjId} 0 R >>`
    ]);
    pageObjIds.push(pageId);
  }

  objects[catalogObjId - 1] = encoder.encode(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);
  objects[pagesObjId - 1] = encoder.encode(
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`
  );
  objects[fontRegularId - 1] = encoder.encode(
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`
  );
  objects[fontBoldId - 1] = encoder.encode(
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`
  );

  const fileParts: Uint8Array[] = [];
  let byteLen = 0;
  const pushBytes = (u: Uint8Array) => {
    fileParts.push(u);
    byteLen += u.length;
  };

  // Binary PDF header with high-bit bytes comment
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteLen);
    pushBytes(encoder.encode(`${i + 1} 0 obj\n`));
    pushBytes(objects[i]);
    pushBytes(encoder.encode('\nendobj\n'));
  }

  const xrefOffset = byteLen;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObjId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  pushBytes(encoder.encode(xref));

  return new Blob(fileParts, { type: 'application/pdf' });
}
