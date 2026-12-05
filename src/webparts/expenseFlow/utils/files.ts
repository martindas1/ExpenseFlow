const ALLOWED = ['image/jpeg', 'image/png', 'application/pdf'];

/** Returns an error message, or undefined when the file is acceptable. Pure; exported for tests. */
export function validateReceiptFile(name: string, type: string, sizeBytes: number, maxMB: number): string | undefined {
  const lower = name.toLowerCase();
  const okType = ALLOWED.indexOf(type) >= 0 || /\.(jpe?g|png|pdf)$/.test(lower);
  if (!okType) { return 'Use a JPG, PNG or PDF file.'; }
  if (sizeBytes > maxMB * 1024 * 1024) { return 'The file is larger than ' + maxMB + ' MB.'; }
  return undefined;
}
