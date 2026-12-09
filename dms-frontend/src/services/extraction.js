import * as XLSX from "xlsx";
import mammoth from "mammoth";
import * as pdfjsLib from "pdfjs-dist";
import Tesseract from "tesseract.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url).toString();

export async function extractPdfText(file, onProgress = () => {}) {
  const data = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress(i / pdf.numPages);
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(x => x.str).join(" ") + "\n";
  }
  return text.trim();
}

export async function ocrImage(file, onProgress = () => {}) {
  const result = await Tesseract.recognize(file, "eng", {
    logger: m => m.progress != null && onProgress(m.progress)
  });
  return result.data.text || "";
}

export async function extractDocxText(file) {
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value || "";
}

export async function extractExcelText(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  return wb.SheetNames.map(name => {
    const ws = wb.Sheets[name];
    return `Sheet: ${name}\n${XLSX.utils.sheet_to_csv(ws)}`;
  }).join("\n\n");
}

export async function extractText(file, onProgress) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return extractPdfText(file, onProgress);
  if (["jpg","jpeg","png"].includes(ext)) return ocrImage(file, onProgress);
  if (ext === "docx") return extractDocxText(file);
  if (["xls","xlsx"].includes(ext)) return extractExcelText(file);
  return "";
}
