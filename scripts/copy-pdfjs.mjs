// Puts the PDF.js worker, fonts and decoders where the browser can fetch them.
import { cp, mkdir, rm } from "node:fs/promises";
const from = new URL("../node_modules/pdfjs-dist/", import.meta.url);
const to = new URL("../public/pdfjs/", import.meta.url);
await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });
await cp(new URL("build/pdf.worker.min.mjs", from), new URL("pdf.worker.min.mjs", to));
for (const d of ["cmaps", "standard_fonts", "wasm", "iccs"])
  await cp(new URL(d, from), new URL(d, to), { recursive: true });
