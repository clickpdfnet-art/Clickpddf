export function validateSplitRange(value: string): void;
export function splitPdfFile(file: File, range: string): Promise<Uint8Array>;
export function addSplitPagesToZip(
  file: File,
  zipFolder: { file(name: string, data: Uint8Array): unknown },
): Promise<number>;
