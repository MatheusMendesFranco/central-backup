export const allowedDocumentExtensions = new Set([
  "xlsx", "xls", "csv", "pdf", "docx", "png", "jpg", "jpeg", "webp",
]);

const serverMimeTypes: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

function beginsWith(bytes: Uint8Array, expected: number[]): boolean {
  return expected.every((value, index) => bytes[index] === value);
}

function isCsv(bytes: Uint8Array): boolean {
  if (bytes.some((byte) => byte === 0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function extensionOf(fileName: string): string {
  return fileName.split(".").pop()?.toLowerCase() || "";
}

export function validateDocumentSignature(extension: string, bytes: Uint8Array): boolean {
  if (!allowedDocumentExtensions.has(extension) || bytes.length < 4) return false;
  if (extension === "pdf") return beginsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
  if (extension === "png") return beginsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (extension === "jpg" || extension === "jpeg") return beginsWith(bytes, [0xff, 0xd8, 0xff]);
  if (extension === "webp") return beginsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (extension === "xlsx" || extension === "docx") return beginsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
  if (extension === "xls") return beginsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  return extension === "csv" && isCsv(bytes);
}

export function trustedMimeType(extension: string): string {
  return serverMimeTypes[extension] || "application/octet-stream";
}
