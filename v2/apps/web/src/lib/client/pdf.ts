import type { PDFDocumentProxy } from 'pdfjs-dist';

/** Les décodeurs d'images des documents scannés, servis par le site lui-même. */
const DECODEURS: Readonly<Record<string, string>> = {
  'jbig2.wasm': new URL('pdfjs-dist/wasm/jbig2.wasm', import.meta.url).href,
  'openjpeg.wasm': new URL('pdfjs-dist/wasm/openjpeg.wasm', import.meta.url).href,
  'qcms_bg.wasm': new URL('pdfjs-dist/wasm/qcms_bg.wasm', import.meta.url).href,
};

class Decodeurs {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const adresse = DECODEURS[filename];
    if (!adresse) throw new Error('décodeur inconnu : ' + filename);
    const r = await fetch(adresse);
    if (!r.ok) throw new Error('décodeur indisponible');
    return new Uint8Array(await r.arrayBuffer());
  }
}

/** Ouvre un PDF dans le navigateur. pdf.js n'est chargé qu'à la première ouverture. */
export async function ouvrirPdf(
  octets: Uint8Array,
): Promise<{ pdf: PDFDocumentProxy; detruire: () => void }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const tache = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), {
    type: 'module',
  });
  const lecture = pdfjs.getDocument({
    data: octets,
    worker: pdfjs.PDFWorker.create({ port: tache }),
    // la politique de sécurité du site interdit de fabriquer du code
    isEvalSupported: false,
    enableXfa: false,
    useWorkerFetch: false,
    WasmFactory: Decodeurs,
  });
  const detruire = (): void =>
    void lecture
      .destroy()
      .catch(() => undefined)
      .finally(() => tache.terminate());
  try {
    return { pdf: await lecture.promise, detruire };
  } catch (e) {
    detruire();
    throw e;
  }
}
