import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import JSZip from 'jszip';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addSplitPagesToZip, splitPdfFile, validateSplitRange } from '../src/utils/pdfSplitEngine.mjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function makePdf(pageCount) {
  const document = await PDFDocument.create();
  for (let page = 1; page <= pageCount; page++) {
    document.addPage([300 + page * 10, 400 + page * 10]).drawText(`Source page ${page}`, { x: 20, y: 30 });
  }
  return document.save({ useObjectStreams: false });
}

function makeEncryptedPdf() {
  const objects = [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >> /Contents 4 0 R >>\nendobj',
    '4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj',
    '5 0 obj\n<< /Filter /Standard /V 1 /R 2 /O <00000000000000000000000000000000> /U <00000000000000000000000000000000> /P -4 >>\nendobj',
  ];
  let pdf = `${objects.join('\n')}\n`;
  const offsets = [0];
  for (let number = 1; number <= 5; number++) offsets[number] = pdf.indexOf(`${number} 0 obj`);
  const xrefOffset = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (let number = 1; number <= 5; number++) {
    pdf += `${String(offsets[number]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size 6 /Root 1 0 R /Encrypt 5 0 R /ID [<0123456789ABCDEF0123456789ABCDEF><0123456789ABCDEF0123456789ABCDEF>] >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

async function renderedPageText(bytes, pageNumber) {
  const pdf = await getDocument({
    data: new Uint8Array(bytes),
    disableWorker: true,
    standardFontDataUrl: path.join(appDir, 'node_modules/pdfjs-dist/standard_fonts/'),
  }).promise;
  const page = await pdf.getPage(pageNumber);
  const text = await page.getTextContent();
  const operatorList = await page.getOperatorList();
  return {
    text: text.items.map((item) => item.str).join(' '),
    formAppearances: operatorList.fnArray.filter((operation) => operation === OPS.paintFormXObjectBegin).length,
  };
}

test('extracts selected page ranges and single pages in the requested order', async () => {
  const file = new File([await makePdf(5)], 'source.pdf', { type: 'application/pdf' });
  const rangeOutput = await PDFDocument.load(await splitPdfFile(file, '2-3, 5'));

  assert.equal(rangeOutput.getPageCount(), 3);
  assert.deepEqual(rangeOutput.getPages().map((page) => page.getSize()), [
    { width: 320, height: 420 },
    { width: 330, height: 430 },
    { width: 350, height: 450 },
  ]);
  for (const [index, sourcePage] of [2, 3, 5].entries()) {
    assert.match((await renderedPageText(await rangeOutput.save(), index + 1)).text, new RegExp(`Source page ${sourcePage}`));
  }

  const singlePage = await PDFDocument.load(await splitPdfFile(file, '4'));
  assert.equal(singlePage.getPageCount(), 1);
  assert.match((await renderedPageText(await singlePage.save(), 1)).text, /Source page 4/);
});

test('creates a ZIP containing one valid single-page PDF for each source page', async () => {
  const file = new File([await makePdf(3)], 'every-page.pdf', { type: 'application/pdf' });
  const archive = new JSZip();
  const folder = archive.folder('ClickPDF_Split_Pages');
  assert.ok(folder);
  assert.equal(await addSplitPagesToZip(file, folder), 3);

  const zipped = await JSZip.loadAsync(await archive.generateAsync({ type: 'uint8array' }));
  const entries = Object.keys(zipped.files).filter((name) => name.endsWith('.pdf')).sort();
  assert.deepEqual(entries, [
    'ClickPDF_Split_Pages/page-1.pdf',
    'ClickPDF_Split_Pages/page-2.pdf',
    'ClickPDF_Split_Pages/page-3.pdf',
  ]);
  for (let page = 1; page <= 3; page++) {
    const output = await PDFDocument.load(await zipped.file(entries[page - 1]).async('uint8array'));
    assert.equal(output.getPageCount(), 1);
    assert.match((await renderedPageText(await output.save(), 1)).text, new RegExp(`Source page ${page}`));
  }
});

test('rejects empty, zero, reversed, malformed, and out-of-range selections', async () => {
  const invalidCases = [
    ['', /enter at least one page number or range/i],
    ['0', /page numbers start at 1/i],
    ['5-2', /range 5-2 is backwards/i],
    ['abc', /use page numbers or ranges/i],
    ['1,,3', /use page numbers or ranges/i],
  ];
  for (const [input, message] of invalidCases) {
    assert.throws(() => validateSplitRange(input), message);
  }

  const file = new File([await makePdf(4)], 'four-pages.pdf', { type: 'application/pdf' });
  await assert.rejects(splitPdfFile(file, '5'), /Page 5 is beyond the end of "four-pages\.pdf".*4 pages/i);
  await assert.rejects(splitPdfFile(file, '2-5'), /Range 2-5 is beyond the end of "four-pages\.pdf".*4 pages/i);
});

test('keeps filled text and checked checkbox visible after splitting without changing the source form', async () => {
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  const form = source.getForm();
  const text = form.createTextField('contact.name');
  text.setText('Ada Lovelace');
  text.addToPage(page, { x: 30, y: 100, width: 180, height: 24 });
  const checkbox = form.createCheckBox('contact.approved');
  checkbox.addToPage(page, { x: 30, y: 60, width: 18, height: 18 });
  checkbox.check();
  const outlines = source.context.obj({ Type: 'Outlines', Count: 1 });
  const outlinesRef = source.context.register(outlines);
  const bookmark = source.context.obj({
    Title: PDFString.of('Form page'),
    Parent: outlinesRef,
    Dest: [page.ref, PDFName.of('Fit')],
  });
  const bookmarkRef = source.context.register(bookmark);
  outlines.set(PDFName.of('First'), bookmarkRef);
  outlines.set(PDFName.of('Last'), bookmarkRef);
  source.catalog.set(PDFName.of('Outlines'), outlinesRef);
  form.updateFieldAppearances();
  const sourceBytes = await source.save({ useObjectStreams: false });
  const file = new File([sourceBytes], 'filled-form.pdf', { type: 'application/pdf' });

  const splitBytes = await splitPdfFile(file, '1');
  const output = await PDFDocument.load(splitBytes);
  assert.equal(output.getForm().getFields().length, 0, 'fields are flattened in the extracted output');
  assert.equal(output.catalog.get(PDFName.of('Outlines')), undefined, 'bookmarks are not included in the extracted output');
  const rendered = await renderedPageText(splitBytes, 1);
  assert.match(rendered.text, /Ada Lovelace/);
  assert.ok(rendered.formAppearances >= 2, 'the text and checked-box appearances are drawn on the output page');
  const unchangedSource = await PDFDocument.load(sourceBytes);
  assert.equal(unchangedSource.getForm().getFields().length, 2, 'the source still has editable fields');
  assert.ok(unchangedSource.catalog.get(PDFName.of('Outlines')), 'the source still has its bookmark');
});

test('reports password-protected and damaged input with the file name and recovery steps', async () => {
  await assert.rejects(
    splitPdfFile(new File([makeEncryptedPdf()], 'locked.pdf', { type: 'application/pdf' }), '1'),
    /"locked\.pdf" is password-protected.*remove its password/i,
  );

  const validPdf = await makePdf(2);
  await assert.rejects(
    splitPdfFile(new File([validPdf.slice(0, validPdf.length - 24)], 'damaged.pdf', { type: 'application/pdf' }), '1'),
    /Could not read "damaged\.pdf".*damaged or not a valid PDF.*re-saving it/i,
  );
});
