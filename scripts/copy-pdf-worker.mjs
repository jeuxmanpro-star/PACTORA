import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const source = resolve("node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs");
const destination = resolve("public/pdf.worker.mjs");
await mkdir(dirname(destination), { recursive: true });
await copyFile(source, destination);
console.log("PDF.js worker copied to public/pdf.worker.mjs");
