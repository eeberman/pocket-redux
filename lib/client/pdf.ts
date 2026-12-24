import type { PDFDocumentProxy } from "pdfjs-dist";

export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  try {
    // PDF.js takes over the buffer that it gets, so give it a copy.
    return await pdfjs.getDocument({
      data: bytes.slice(), cMapUrl: "/pdfjs/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/", iccUrl: "/pdfjs/iccs/",
    }).promise;
  } catch (e) {
    throw new Error((e as Error).name === "PasswordException" ? "This PDF needs a password, so it cannot be opened here." : "This PDF file is damaged.");
  }
}
