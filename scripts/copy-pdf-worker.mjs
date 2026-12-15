import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const candidates = [
  resolve("node_modules/pdfjs-dist/build/pdf.worker.min.mjs"),
  resolve("node_modules/pdfjs-dist/build/pdf.worker.mjs"),
  resolve("node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
  resolve("node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"),
];
const source = candidates.find((candidate) => existsSync(candidate));
if (!source) {
  throw new Error("PDF.js worker asset was not found after dependency installation.");
}

const destination = resolve("public/pdf.worker.min.mjs");
mkdirSync(dirname(destination), { recursive: true });
copyFileSync(source, destination);
process.stdout.write("Copied PDF.js worker to public/pdf.worker.min.mjs\n");
