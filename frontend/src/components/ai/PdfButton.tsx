import { useState } from "react";
import { FileDown, Loader2, TriangleAlert } from "lucide-react";

import type { PdfSubject } from "../../lib/report-pdf/download";

/** Downloads the analysis on screen as a PDF. What makes it is loaded only here. */
export function PdfButton({ subject, quiet = false }: { subject: PdfSubject; quiet?: boolean }) {
  const [state, setState] = useState<"ready" | "making" | "failed">("ready");

  async function make() {
    setState("making");
    try {
      const { downloadPdf } = await import("../../lib/report-pdf/download");
      await downloadPdf(subject);
      setState("ready");
    } catch {
      setState("failed");
    }
  }

  return (
    <button type="button" disabled={state === "making"} onClick={() => void make()} aria-live="polite"
      title={state === "failed" ? "The PDF could not be made. Check your connection and try again." : "Download this analysis with its charts"}
      className={`qn-btn ${quiet ? "qn-btn-ghost qn-btn-sm" : "qn-btn-secondary"}`}>
      {state === "making" ? <Loader2 size={13} className="animate-spin" /> : state === "failed" ? <TriangleAlert size={13} /> : <FileDown size={13} />}
      {state === "making" ? "Making the PDF" : state === "failed" ? "Failed, try again" : "Download PDF"}
    </button>
  );
}
