import { PDFDocument } from 'pdf-lib';

function getSplitRanges(value) {
  const input = String(value ?? '').trim();
  if (!input) {
    throw new Error('Enter at least one page number or range, for example 1-3, 5.');
  }

  return input.split(',').map((part) => {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) {
      throw new Error('Use page numbers or ranges such as 1-3, 5. Check for letters or empty entries.');
    }

    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      throw new Error('Page numbers must be whole numbers.');
    }
    if (start < 1 || end < 1) {
      throw new Error('Page numbers start at 1. Enter positive whole numbers.');
    }
    if (end < start) {
      throw new Error(`Range ${start}-${end} is backwards. Put the lower page first.`);
    }
    return { start, end };
  });
}

export function validateSplitRange(value) {
  getSplitRanges(value);
}

function getPageNumbers(value, pageCount, fileName) {
  const ranges = getSplitRanges(value);
  const pages = [];
  for (const { start, end } of ranges) {
    if (end > pageCount) {
      const requestedPage = start === end ? `Page ${start}` : `Range ${start}-${end}`;
      throw new Error(`${requestedPage} is beyond the end of "${fileName}". This PDF has ${pageCount} pages.`);
    }
    for (let page = start; page <= end; page++) pages.push(page);
  }
  return pages;
}

async function loadSplitSource(file) {
  let source;
  try {
    source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/encrypt/i.test(message)) {
      throw new Error(`"${file.name}" is password-protected. Remove its password in a trusted PDF app, then try again.`);
    }
    if (/failed to parse PDF document|no PDF header found|unexpected end of input|invalid PDF structure/i.test(message)) {
      throw new Error(`Could not read "${file.name}". It may be damaged or not a valid PDF. Try opening and re-saving it in a PDF app.`);
    }
    throw new Error(`Could not open "${file.name}": ${message}`);
  }

  const form = source.getForm();
  if (form.getFields().length > 0) {
    try {
      form.flatten({ updateFieldAppearances: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not preserve filled form values in "${file.name}". Try printing or flattening the PDF in a PDF app, then retry. (${detail})`);
    }
  }
  return source;
}

async function copyPdfPages(source, pageNumbers) {
  const output = await PDFDocument.create();
  const pages = await output.copyPages(source, pageNumbers.map((page) => page - 1));
  pages.forEach((page) => output.addPage(page));
  return output.save({ useObjectStreams: true });
}

export async function splitPdfFile(file, range) {
  validateSplitRange(range);
  const source = await loadSplitSource(file);
  const pages = getPageNumbers(range, source.getPageCount(), file.name);
  return copyPdfPages(source, pages);
}

export async function addSplitPagesToZip(file, zipFolder) {
  const source = await loadSplitSource(file);
  const pageCount = source.getPageCount();
  if (pageCount < 1) throw new Error(`"${file.name}" has no pages to extract.`);

  const digits = String(pageCount).length;
  for (let page = 1; page <= pageCount; page++) {
    const bytes = await copyPdfPages(source, [page]);
    zipFolder.file(`page-${String(page).padStart(digits, '0')}.pdf`, bytes);
  }
  return pageCount;
}
