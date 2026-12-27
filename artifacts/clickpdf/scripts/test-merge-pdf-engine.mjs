import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import test from 'node:test';
import { PDFArray, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inflateSync } from 'node:zlib';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(appDir, 'dist', 'public', 'assets');
const workerFile = (await readdir(assetsDir)).find((name) => /^pdfOperations\.worker-.*\.js$/.test(name));
if (!workerFile) throw new Error('Build the ClickPDF app before testing the Merge PDF worker.');
const workerUrl = pathToFileURL(path.join(assetsDir, workerFile)).href;

async function mergeFiles(files) {
  const filePayloads = await Promise.all(files.map(async (file) => ({
    name: file.name,
    type: file.type,
    bytes: await file.arrayBuffer(),
  })));
  const shim = `
    const { parentPort, workerData } = require('node:worker_threads');
    globalThis.self = { postMessage(message, options) {
      parentPort.postMessage(message, options?.transfer || []);
    }};
    parentPort.on('message', (data) => self.onmessage({
      data: {
        ...data,
        files: data.files.map(({ name, type, bytes }) => new File([bytes], name, { type })),
      },
    }));
    import(workerData).then(() => parentPort.postMessage({ type: 'ready' }));
  `;
  const worker = new Worker(shim, { eval: true, workerData: workerUrl });
  try {
    return await new Promise((resolve, reject) => {
      worker.on('error', reject);
      worker.on('message', (message) => {
        if (message.type === 'ready') worker.postMessage({ operation: 'merge', files: filePayloads });
        if (message.type === 'result') resolve(message.data);
        if (message.type === 'error') reject(new Error(message.message));
      });
    });
  } finally {
    await worker.terminate();
  }
}

function readPageText(document, pageNumber) {
  const page = document.getPages()[pageNumber - 1];
  const contents = document.context.lookup(page.node.get(PDFName.of('Contents')));
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
  return streams.flatMap((streamOrRef) => {
    const stream = document.context.lookup(streamOrRef);
    const raw = stream.contents;
    const filter = stream.dict.get(PDFName.of('Filter'))?.toString();
    const decoded = filter === '/FlateDecode' ? inflateSync(raw).toString('latin1') : Buffer.from(raw).toString('latin1');
    return [...decoded.matchAll(/<([0-9A-F]+)>\s*Tj/g)].map((match) => Buffer.from(match[1], 'hex').toString('utf8'));
  }).join(' ');
}

async function makePdf(text, size) {
  const document = await PDFDocument.create();
  document.addPage(size).drawText(text, { x: 30, y: 40 });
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
  for (let objectNumber = 1; objectNumber <= 5; objectNumber++) {
    offsets[objectNumber] = pdf.indexOf(`${objectNumber} 0 obj`);
  }
  const xrefOffset = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (let objectNumber = 1; objectNumber <= 5; objectNumber++) {
    pdf += `${String(offsets[objectNumber]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size 6 /Root 1 0 R /Encrypt 5 0 R /ID [<0123456789ABCDEF0123456789ABCDEF><0123456789ABCDEF0123456789ABCDEF>] >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

test('merges two readable PDFs in file order and keeps each page size and text', async () => {
  const first = await makePdf('First source page', [612, 792]);
  const second = await makePdf('Second source page', [300, 500]);
  const mergedBytes = await mergeFiles([
    new File([first], 'first.pdf', { type: 'application/pdf' }),
    new File([second], 'second.pdf', { type: 'application/pdf' }),
  ]);
  const merged = await PDFDocument.load(mergedBytes);

  assert.equal(merged.getPageCount(), 2);
  assert.deepEqual(merged.getPages().map((page) => page.getSize()), [
    { width: 612, height: 792 },
    { width: 300, height: 500 },
  ]);
  assert.match(readPageText(merged, 1), /First source page/);
  assert.match(readPageText(merged, 2), /Second source page/);
});

test('keeps tested external links but does not copy form fields or bookmarks', async () => {
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  page.drawText('Interactive source page', { x: 30, y: 40 });
  source.getForm().createTextField('contact.name').addToPage(page, {
    x: 30, y: 100, width: 180, height: 24,
  });

  const link = source.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [30, 50, 200, 70],
    Border: [0, 0, 0],
    A: { S: 'URI', URI: PDFString.of('https://example.com') },
  });
  page.node.set(PDFName.of('Annots'), source.context.obj([source.context.register(link)]));

  const outlines = source.context.obj({ Type: 'Outlines', Count: 1 });
  const outlinesRef = source.context.register(outlines);
  const bookmark = source.context.obj({
    Title: PDFString.of('Start'),
    Parent: outlinesRef,
    Dest: [page.ref, PDFName.of('Fit')],
  });
  const bookmarkRef = source.context.register(bookmark);
  outlines.set(PDFName.of('First'), bookmarkRef);
  outlines.set(PDFName.of('Last'), bookmarkRef);
  source.catalog.set(PDFName.of('Outlines'), outlinesRef);

  const sourceBytes = await source.save({ useObjectStreams: false });
  const sourceDocument = await PDFDocument.load(sourceBytes);
  assert.equal(sourceDocument.getForm().getFields().length, 1);
  assert.ok(sourceDocument.catalog.get(PDFName.of('Outlines')));

  const mergedBytes = await mergeFiles([
    new File([sourceBytes], 'interactive.pdf', { type: 'application/pdf' }),
  ]);
  const merged = await PDFDocument.load(mergedBytes);
  assert.equal(merged.getForm().getFields().length, 0);
  assert.equal(merged.catalog.get(PDFName.of('Outlines')), undefined);
  const annotations = merged.context.lookup(
    merged.getPages()[0].node.get(PDFName.of('Annots')),
  );
  const linkRef = annotations.asArray().find((ref) => {
    const annotation = merged.context.lookup(ref);
    return annotation.get(PDFName.of('Subtype'))?.toString() === '/Link';
  });
  assert.ok(linkRef, 'the external link annotation is retained');
  const action = merged.context.lookup(merged.context.lookup(linkRef).get(PDFName.of('A')));
  assert.equal(action.get(PDFName.of('URI')).decodeText(), 'https://example.com');
});

test('keeps filled text and checkbox appearances when merging a form PDF with another PDF', async () => {
  const source = await PDFDocument.create();
  const page = source.addPage([612, 792]);
  const form = source.getForm();
  const name = form.createTextField('contact.name');
  name.setText('Ada Lovelace');
  name.addToPage(page, { x: 30, y: 100, width: 180, height: 24 });
  const approved = form.createCheckBox('contact.approved');
  approved.addToPage(page, { x: 30, y: 60, width: 18, height: 18 });
  approved.check();
  form.updateFieldAppearances();
  const sourceBytes = await source.save({ useObjectStreams: false });

  const mergedBytes = await mergeFiles([
    new File([sourceBytes], 'filled-form.pdf', { type: 'application/pdf' }),
    new File([await makePdf('Second source page', [300, 500])], 'second.pdf', { type: 'application/pdf' }),
  ]);
  const merged = await PDFDocument.load(mergedBytes);
  assert.equal(merged.getPageCount(), 2);
  assert.equal(merged.getForm().getFields().length, 0, 'form fields are flattened, not editable in the merged output');

  const rendered = await getDocument({
    data: new Uint8Array(mergedBytes),
    disableWorker: true,
    standardFontDataUrl: path.join(appDir, 'node_modules/pdfjs-dist/standard_fonts/'),
  }).promise;
  const firstPage = await rendered.getPage(1);
  const text = await firstPage.getTextContent();
  assert.ok(text.items.some((item) => item.str === 'Ada Lovelace'), 'the filled text value remains visible');
  const operatorList = await firstPage.getOperatorList();
  assert.ok(
    operatorList.fnArray.filter((operation) => operation === OPS.paintFormXObjectBegin).length >= 2,
    'the filled text and checked checkbox appearances are painted on the page',
  );

  const secondPageText = await (await rendered.getPage(2)).getTextContent();
  assert.ok(secondPageText.items.some((item) => item.str.includes('Second source page')));

  const original = await PDFDocument.load(sourceBytes);
  assert.equal(original.getForm().getFields().length, 2, 'the source file still retains its editable form fields');
});

test('rejects encrypted and unreadable PDFs with the source filename', async () => {
  await assert.rejects(
    mergeFiles([new File([makeEncryptedPdf()], 'locked.pdf', { type: 'application/pdf' })]),
    /"locked\.pdf" is password-protected.*unlock it in the app/i,
  );
  const readablePdf = await makePdf('Truncated source', [300, 400]);
  await assert.rejects(
    mergeFiles([new File([readablePdf.slice(0, readablePdf.length - 24)], 'corrupted.pdf', { type: 'application/pdf' })]),
    /Could not read "corrupted\.pdf".*damaged.*re-saving it/i,
  );
});
