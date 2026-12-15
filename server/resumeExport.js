// Resume export in pure Node: PDF via PDFKit, DOCX via docx, highlights on an
// uploaded PDF via pdfjs (text positions) and pdf-lib (annotations). No Python.
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import * as fontkit from 'fontkit';
import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import { PDFDocument as PdfLibDocument, PDFHexString } from 'pdf-lib';
import { resolveResumeLayout } from './resumeLayout.js';

const templates = JSON.parse(readFileSync(new URL('./resume_layouts.json', import.meta.url), 'utf8')).templates;
const SECTION_LABELS = { education: '教育经历', skills: '专业技能', projects: '项目经历', experience: '工作与实习经历', awards: '荣誉与证书' };
const A4 = [595.28, 841.89];
const TIMEOUT_MS = 30_000;

export function renderResume(resume, format, options = {}) {
  if (!['pdf', 'docx'].includes(format)) throw new Error('不支持的简历格式。');
  if (!resume?.name) throw new Error('请先生成优化后的简历。');
  const layout = resolveResumeLayout(resume, options);
  const style = { ...templates[layout.template], sectionOrder: layout.sectionOrder };
  const content = resumeContent(resume, style);
  return withTimeout(format === 'pdf' ? renderPdf(content, style) : renderDocx(content, style), '简历导出超时，请重试。');
}

export function annotatePdf(filename, annotations) {
  return withTimeout(highlightPdf(filename, annotations), '简历批注超时，请重试。');
}

const text = value => String(value ?? '').replaceAll('\x00', '');
const number = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;

function withTimeout(promise, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), TIMEOUT_MS); })]).finally(() => clearTimeout(timer));
}

// Presentation only: every confirmed section and string survives, in layout order.
function resumeContent(resume, style) {
  const items = key => {
    const values = (Array.isArray(resume[key]) ? resume[key] : []).map(value => text(value).trim()).filter(Boolean);
    return key === 'skills' && values.length ? [values.join(' · ')] : values;
  };
  return {
    name: text(resume.name) || '个人简历',
    subtitles: [resume.targetTitle || resume.title, resume.sourceNotice, Object.values(resume.contact || {}).filter(Boolean).map(text).join('  ·  ')].map(text).filter(Boolean),
    summary: text(resume.summary).trim(),
    sections: style.sectionOrder.map(key => ({ label: SECTION_LABELS[key], items: items(key) })).filter(section => section.items.length),
  };
}

// System CJK fonts by platform. A .ttc collection is opened by its first face.
function findCjkFont() {
  const windows = process.env.SystemRoot || 'C:/Windows';
  const candidates = [process.env.RESUME_PROTOCOL_FONT,
    path.join(windows, 'Fonts', 'msyh.ttc'), path.join(windows, 'Fonts', 'simhei.ttf'), path.join(windows, 'Fonts', 'simsun.ttc'),
    '/System/Library/Fonts/STHeiti Medium.ttc', '/System/Library/Fonts/Hiragino Sans GB.ttc', '/Library/Fonts/Arial Unicode.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc', '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc'];
  const file = candidates.find(candidate => candidate && existsSync(candidate));
  if (!file) throw new Error('导出 PDF 需要中文字体。请安装 Noto Sans CJK，或用 RESUME_PROTOCOL_FONT 指定字体文件。');
  const font = fontkit.openSync(file);
  return { file, family: font.fonts ? font.fonts[0].postscriptName : undefined };
}

function renderPdf(content, style) {
  const margin = { left: 42, right: 42, top: 34, bottom: 42, ...style.margin };
  const bodySize = Math.max(10.5, number(style.bodySize, 10.5));
  const leading = Math.max(bodySize + 4, number(style.leading, 16));
  const itemGap = number(style.itemGap, 5), sectionGap = number(style.sectionGap, 8);
  const font = findCjkFont();
  const doc = new PDFDocument({ size: A4, margins: margin, info: { Title: `${content.name} - 简历`, Author: '' } });
  doc.registerFont('Resume', font.file, font.family);
  doc.font('Resume');
  // The page number is drawn when a page opens, so text extraction reads it before
  // the page's content and a paragraph that runs across pages stays contiguous.
  let pageNumber = 0;
  const numberPage = () => {
    const { x, y } = doc, size = doc._fontSize, bottomMargin = doc.page.margins.bottom;
    doc.save();
    doc.page.margins.bottom = 0;
    doc.fontSize(8).fillColor('#777777').text(String(++pageNumber), 0, A4[1] - 25 - 8, { width: 550, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottomMargin;
    doc.restore();
    doc.fontSize(size); doc.x = x; doc.y = y;
  };
  numberPage();
  doc.on('pageAdded', numberPage);
  const width = A4[0] - margin.left - margin.right;
  const bottom = A4[1] - margin.bottom;
  const write = (value, size, color, gapAfter, lineHeight = leading) => {
    doc.fontSize(size).fillColor(color).text(value, margin.left, doc.y, { width, lineGap: lineHeight - size * 1.2 + 0.0001 });
    doc.y += gapAfter;
  };
  const height = (value, size, lineHeight = leading) => doc.fontSize(size).heightOfString(value, { width, lineGap: lineHeight - size * 1.2 });
  write(content.name, number(style.titleSize, 21), '#252525', 5, 29);
  for (const line of content.subtitles) write(line, 10.5, '#555555', 3, 15);
  if (content.summary) { doc.y += 6; write(content.summary, bodySize, '#252525', itemGap); }
  const sectionSize = number(style.sectionSize, 12.5);
  for (const section of content.sections) {
    doc.y += sectionGap;
    // Keep a heading with the start of its first item: at least two lines of it.
    const needed = height(section.label, sectionSize, 17) + 4 + Math.min(height(section.items[0], bodySize), leading * 2.2);
    if (doc.y + needed > bottom) doc.addPage();
    write(section.label, sectionSize, '#111111', 4, 17);
    for (const item of section.items) {
      const short = item.length <= number(style.paragraphKeepChars, 180);
      if (short && doc.y + height(item, bodySize) > bottom) doc.addPage();
      write(item, bodySize, '#252525', itemGap);
    }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function renderDocx(content, style) {
  const pt = value => Math.round(value * 20);
  const margin = { left: 42, right: 42, top: 34, bottom: 42, ...style.margin };
  const bodySize = Math.max(10.5, number(style.bodySize, 10.5));
  const lineRatio = Math.max(1.18, number(style.leading, 16) / bodySize);
  const keepChars = number(style.paragraphKeepChars, 180);
  const font = { ascii: 'Microsoft YaHei', hAnsi: 'Microsoft YaHei', eastAsia: 'Microsoft YaHei' };
  const paragraph = (value, { size = bodySize, bold = false, color = '252525', after = number(style.itemGap, 5), keepLines = true, keepNext = false } = {}) => new Paragraph({
    keepLines, keepNext, spacing: { after: pt(after), line: Math.round(lineRatio * 240) }, alignment: AlignmentType.LEFT,
    children: text(value).split('\n').map((part, index) => new TextRun({ text: part, break: index ? 1 : 0, font, size: Math.round(size * 2), bold, color })),
  });
  const children = [paragraph(content.name, { size: number(style.titleSize, 21), bold: true, color: '111111', after: 4 })];
  content.subtitles.forEach((line, index) => children.push(paragraph(line, { size: 10.5, color: '555555', after: index === content.subtitles.length - 1 ? 5 : 2 })));
  if (content.summary) children.push(paragraph(content.summary, { keepLines: content.summary.length <= keepChars }));
  for (const section of content.sections) {
    children.push(paragraph(section.label, { size: number(style.sectionSize, 12.5), bold: true, color: '111111', after: 3, keepNext: true }));
    for (const item of section.items) children.push(paragraph(item, { keepLines: item.length <= keepChars }));
  }
  const document = new Document({
    creator: '', title: `${content.name} - 简历`,
    styles: { default: { document: { run: { font, size: Math.round(bodySize * 2) } } } },
    sections: [{ properties: { page: { size: { width: pt(A4[0]), height: pt(A4[1]) }, margin: { top: pt(margin.top), bottom: pt(margin.bottom), left: pt(margin.left), right: pt(margin.right) } } }, children }],
  });
  return Packer.toBuffer(document);
}

// Highlights each quote where its characters can be located on a page, one
// highlight per visual row. Glyph positions are spread across each text run.
async function highlightPdf(filename, annotations = []) {
  const bytes = await readFile(filename);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const source = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, isEvalSupported: false, verbosity: 0 }).promise;
  const output = await PdfLibDocument.load(bytes, { updateMetadata: false });
  try {
    const pages = [];
    for (let number = 1; number <= source.numPages; number++) {
      const { items } = await (await source.getPage(number)).getTextContent();
      const chars = [];
      for (const item of items) {
        if (!item.str) continue;
        const [a, b, , , x, y] = item.transform;
        const size = item.height || Math.hypot(a, b) || 10;
        const step = (item.width || size * item.str.length) / item.str.length;
        [...item.str].forEach((char, index) => { if (char.trim()) chars.push({ char, x0: x + step * index, x1: x + step * (index + 1), base: y, size }); });
      }
      pages.push({ chars, stream: chars.map(c => c.char).join('') });
    }
    for (const note of annotations.slice(0, 40)) {
      const quote = text(note?.quote).replace(/\s+/g, '');
      if ([...quote].length < 3) continue;
      const pageIndex = pages.findIndex(page => page.stream.includes(quote));
      if (pageIndex < 0) continue;
      const { chars, stream } = pages[pageIndex];
      const start = [...stream.slice(0, stream.indexOf(quote))].length;
      const rows = [];
      for (const c of chars.slice(start, start + [...quote].length)) {
        const row = rows.find(r => Math.abs(r[0].base - c.base) < 3);
        if (row) row.push(c); else rows.push([c]);
      }
      const page = output.getPage(pageIndex);
      const contents = `${text(note.issue)}\n建议：${text(note.suggestion)}\n原因：${text(note.reason)}`;
      for (const row of rows) {
        const left = Math.min(...row.map(c => c.x0)), right = Math.max(...row.map(c => c.x1));
        const low = Math.min(...row.map(c => c.base - c.size * 0.2)), high = Math.max(...row.map(c => c.base + c.size * 0.85));
        const annotation = output.context.register(output.context.obj({
          Type: 'Annot', Subtype: 'Highlight', F: 4, Rect: [left, low, right, high], QuadPoints: [left, high, right, high, left, low, right, low],
          C: [1, 0.878, 0.541], Contents: PDFHexString.fromText(contents), T: PDFHexString.fromText('Loomi'),
        }));
        page.node.addAnnot(annotation);
      }
    }
    // Plain objects (no object streams) keep the annotations readable by every viewer.
    return Buffer.from(await output.save({ useObjectStreams: false }));
  } finally {
    await source.destroy();
  }
}

