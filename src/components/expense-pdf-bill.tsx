"use client";

import { ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { isEmbeddedBillPdf, pdfMime } from "@/lib/expense-bill";
import { MediaReadError, useMediaPreview } from "./cloud-media";
import { Button } from "./ui";

export function ExpensePdfBill({ path }: { path: string }) {
  const preview = useMediaPreview(path);
  if (preview.loading) return <p role="status" className="hint">Loading attachment…</p>;
  if (preview.error) return <MediaReadError attachment onRetry={preview.retry} />;
  if (!preview.url || preview.mime !== pdfMime) return <p role="alert">This attachment is unavailable.</p>;
  return <BillPreview key={preview.url} source={preview.url} />;
}

function BillPreview({ source }: { source: string }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [zoomed, setZoomed] = useState(false);
  const [url, setUrl] = useState(isEmbeddedBillPdf(source) ? "" : source);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    let localUrl = "";
    async function load() {
      // The private media hook already downloaded the bill. Only local/demo bills
      // need a blob URL here, since browsers restrict opening data URLs in a tab.
      if (isEmbeddedBillPdf(source)) {
        const blob = await fetch(source).then(response => response.blob());
        if (!active) return;
        localUrl = URL.createObjectURL(blob);
        setUrl(localUrl);
      }
      const pdfjs = await import("pdfjs-dist");
      if (!active) return;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
      task = pdfjs.getDocument({ url: localUrl || source, stopAtErrors: true });
      const document = await task.promise;
      if (active) setPdf(document);
    }
    void load().catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      void task?.destroy();
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [source]);

  return <section aria-label="Expense bill" className="expense-pdf">
    <div className="expense-pdf-tools">
      {pdf && !failed && <>
        {pdf.numPages > 1 && <>
          <Button variant="secondary" aria-label="Previous bill page" disabled={page === 1} onClick={() => setPage(page - 1)}>
            <ChevronLeft size={16} />
          </Button>
          <span aria-live="polite">{page} / {pdf.numPages}</span>
          <Button variant="secondary" aria-label="Next bill page" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}>
            <ChevronRight size={16} />
          </Button>
        </>}
        <Button variant="secondary" aria-label={zoomed ? "Fit bill to width" : "Zoom in on bill"} onClick={() => setZoomed(!zoomed)}>
          {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
        </Button>
      </>}
      {url && <>
        <a className="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer">Open PDF</a>
        <a className="btn btn-secondary" href={url} download="Expense bill.pdf"><Download size={16} />Download</a>
      </>}
    </div>
    {failed ? <p role="status" className="hint">Preview unavailable. Open the PDF separately or download it.</p> :
      pdf ? <BillPage key={page} pdf={pdf} page={page} zoomed={zoomed} /> :
        <p role="status" className="hint">Loading PDF preview…</p>}
  </section>;
}

function BillPage({ pdf, page, zoomed }: { pdf: PDFDocumentProxy; page: number; zoomed: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let active = true;
    let render: RenderTask | undefined;
    async function draw() {
      const sheet = await pdf.getPage(page);
      const element = canvas.current;
      if (!active || !element) return;
      // Bound the bitmap even for oversized scans and render only the current page.
      const { width, height } = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: Math.min(1600 / width, 3200 / height) });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      render = sheet.render({ canvas: element, viewport });
      await render.promise;
      if (active) setState("ready");
    }
    void draw().catch(() => { if (active) setState("failed"); });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, page]);

  return <div className="expense-pdf-page" tabIndex={0} role="region" aria-label="Bill preview">
    {state !== "ready" && <p role="status" className="hint">{state === "failed"
      ? "Page preview unavailable. Open the PDF separately or download it." : "Loading bill page…"}</p>}
    <canvas ref={canvas} role="img" aria-label={`Expense bill page ${page} of ${pdf.numPages}`} hidden={state !== "ready"}
      style={{ width: zoomed ? "200%" : "100%" }} />
  </div>;
}
