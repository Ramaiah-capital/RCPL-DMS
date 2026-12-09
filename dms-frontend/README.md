# Enterprise DMS — Frontend Only

A fully functional local-first Document Management System built with React + Vite + JavaScript + custom CSS.

## Stack
- React + Vite
- Custom CSS (no Tailwind / Bootstrap / Material UI)
- IndexedDB via `idb` for documents and metadata
- LocalStorage for theme/preferences
- PDF.js for PDF text extraction
- Mammoth for DOCX extraction
- SheetJS for XLS/XLSX extraction
- Tesseract.js for image OCR
- JSZip for backup/import
- Lucide React icons

## Run
```bash
npm install
npm run dev
```

## Important
There is no backend, server database, REST API, Firebase, Supabase, PostgreSQL, MySQL or MongoDB. Uploaded files are stored in the browser's IndexedDB. Because browser storage is local to the browser profile, use Settings → Export Backup regularly.

The browser-only implementation provides a genuine local DMS workflow, but local/demo authentication is intentionally not included as enterprise security.
