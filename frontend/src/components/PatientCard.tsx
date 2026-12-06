import { useRef } from 'react';
import { Barcode } from './Barcode';
import { Button } from './ui';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));
}

/** Mã thẻ khách: mã vạch của MRN để in ra thẻ cứng — quét ở trang Quét mã để mở nhanh hồ sơ. */
export function PatientCard({ mrn, name }: { mrn: string; name: string }) {
  const ref = useRef<HTMLDivElement>(null);

  function print() {
    const svg = ref.current?.querySelector('svg')?.outerHTML ?? '';
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Thẻ ${escapeHtml(mrn)}</title>
<style>body{font-family:system-ui,Arial,sans-serif;margin:0;padding:24px}
.card{width:320px;border:1px solid #ccc;border-radius:12px;padding:18px;text-align:center}
.name{font-weight:600;font-size:16px}.mrn{font-family:ui-monospace,monospace;color:#555;font-size:13px;margin-top:2px}
.bc{margin-top:12px}.bc svg{width:280px;height:64px}</style>
</head><body><div class="card"><div class="name">${escapeHtml(name)}</div><div class="mrn">${escapeHtml(mrn)}</div><div class="bc">${svg}</div></div></body></html>`;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <section className="plate">
      <div className="flex items-center justify-between border-b border-rule bg-surface-sunk px-4 py-2">
        <h2 className="field-label">Mã thẻ khách</h2>
        <Button variant="ghost" className="h-7 px-3 text-xs" onClick={print}>In thẻ</Button>
      </div>
      <div className="p-4">
        <div ref={ref} className="mx-auto max-w-xs">
          <Barcode value={mrn} height={60} />
        </div>
        <p className="tabular mt-1 text-center text-xs text-ink-faint">{mrn}</p>
      </div>
    </section>
  );
}
