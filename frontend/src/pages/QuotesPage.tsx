import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  fetchQuotes, fetchQuote, createQuote, addQuoteLine, removeQuoteLine, setQuoteStatus,
  convertQuote, deleteQuote, updateQuote, QUOTE_STATUS_VI, QUOTE_STATUS_TONE, type Quote,
} from '../lib/quotes';
import { fetchCatalog, vnd } from '../lib/billing';
import { fetchPatients } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, MoneyInput, Skeleton, EmptyState, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const sel = 'h-10 w-full rounded-md border border-rule-strong bg-surface px-2 text-sm text-ink';
const STATUSES = ['', 'draft', 'sent', 'accepted', 'converted', 'rejected'] as const;

export function QuotesPage() {
  const canManage = useAuthStore((s) => s.can)('quote:manage');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const quotes = useQuery({
    queryKey: ['quotes', status, q],
    queryFn: () => fetchQuotes({ status: status || undefined, q: q.trim() || undefined }),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Báo giá liệu trình"
        meta="Chào giá liệu trình cho khách — khách chốt thì chuyển thẳng thành đơn ở Thu ngân"
        action={canManage ? <Button onClick={() => setCreating(true)}>Tạo báo giá</Button> : undefined}
      />

      <div className="flex flex-wrap items-center gap-2">
        {STATUSES.map((s) => (
          <button
            key={s || 'all'}
            type="button"
            onClick={() => setStatus(s)}
            className={cx('rounded-md border px-2.5 py-1 text-xs', status === s ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}
          >
            {s === '' ? 'Tất cả' : QUOTE_STATUS_VI[s]}
          </button>
        ))}
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm mã báo giá / mã bệnh nhân" className="ml-auto h-8 max-w-[14rem] text-xs" />
      </div>

      <section className="plate overflow-hidden">
        {quotes.isLoading ? (
          <div className="p-4"><Skeleton className="h-40" /></div>
        ) : quotes.isError ? (
          <div className="p-4"><Alert>{getErrorMessage(quotes.error)}</Alert></div>
        ) : quotes.data && quotes.data.length > 0 ? (
          <div className="divide-y divide-rule">
            {quotes.data.map((item) => (
              <button key={item.id} type="button" onClick={() => setOpenId(item.id)} className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-surface-sunk">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="tabular font-medium text-accent">{item.code}</span>
                  <span className="tabular text-xs text-ink-soft">{item.patientMrn}</span>
                  <Badge tone={QUOTE_STATUS_TONE[item.status] ?? 'neutral'}>{QUOTE_STATUS_VI[item.status] ?? item.status}</Badge>
                  {item.convertedOrderCode && <span className="text-xs text-ink-faint">→ {item.convertedOrderCode}</span>}
                </div>
                <div className="text-right">
                  <span className="tabular font-medium">{vnd(item.totalVnd)}</span>
                  {item.validUntil && <span className="ml-2 text-xs text-ink-faint">hạn {item.validUntil}</span>}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState title="Chưa có báo giá nào." hint="Tạo báo giá liệu trình rồi chuyển thành đơn khi khách đồng ý." />
        )}
      </section>

      {creating && <CreateDialog onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpenId(id); void quotes.refetch(); }} />}
      {openId && <QuoteDialog quoteId={openId} onClose={() => setOpenId(null)} onChanged={() => void quotes.refetch()} />}
    </div>
  );
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<{ id: string; label: string } | null>(null);
  const [validUntil, setValidUntil] = useState('');
  const [note, setNote] = useState('');

  const search = useQuery({
    queryKey: ['quote-patient-search', term],
    queryFn: () => fetchPatients({ page: 1, pageSize: 8, q: term.trim() }),
    enabled: term.trim().length >= 1,
  });

  const create = useMutation({
    mutationFn: () => createQuote({
      patientId: picked!.id,
      note: note.trim() || undefined,
      validUntil: validUntil || undefined,
    }),
    onSuccess: (quote) => { toast.success('Đã tạo báo giá'); onCreated(quote.id); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <DialogShell eyebrow="Báo giá mới" title="Tạo báo giá" onClose={onClose} maxWidth="max-w-lg">
      <div className="space-y-4 p-5">
        <Field label="Bệnh nhân *">
          {picked ? (
            <div className="flex items-center justify-between rounded-md border border-rule-strong bg-surface px-3 py-2 text-sm">
              <span>{picked.label}</span>
              <button type="button" className="text-xs text-accent" onClick={() => setPicked(null)}>Đổi</button>
            </div>
          ) : (
            <>
              <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Tìm theo tên / mã bệnh nhân / SĐT" autoFocus />
              {term.trim().length >= 1 && (
                <div className="mt-1 max-h-52 overflow-auto rounded-md border border-rule">
                  {search.isLoading ? (
                    <p className="px-3 py-2 text-xs text-ink-soft">Đang tìm…</p>
                  ) : search.data && search.data.data.length > 0 ? (
                    search.data.data.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPicked({ id: p.id, label: `${p.lastName} ${p.firstName} · ${p.mrn}` })}
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-sunk"
                      >
                        <span className="font-medium">{p.lastName} {p.firstName}</span>
                        <span className="tabular ml-2 text-xs text-ink-soft">{p.mrn}</span>
                      </button>
                    ))
                  ) : (
                    <p className="px-3 py-2 text-xs text-ink-soft">Không tìm thấy bệnh nhân.</p>
                  )}
                </div>
              )}
            </>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hạn hiệu lực"><Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></Field>
        </div>
        <Field label="Ghi chú"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: liệu trình trị nám 10 buổi" /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="button" loading={create.isPending} disabled={!picked} onClick={() => create.mutate()}>Tạo</Button>
        </div>
      </div>
    </DialogShell>
  );
}

function QuoteDialog({ quoteId, onClose, onChanged }: { quoteId: string; onClose: () => void; onChanged: () => void }) {
  const canManage = useAuthStore((s) => s.can)('quote:manage');
  const qc = useQueryClient();
  const navigate = useNavigate();

  const { data: quote, isLoading, isError, error } = useQuery({ queryKey: ['quote', quoteId], queryFn: () => fetchQuote(quoteId) });
  const refresh = (q: Quote) => { qc.setQueryData(['quote', quoteId], q); onChanged(); };

  const editable = !!quote && ['draft', 'sent', 'accepted'].includes(quote.status);

  return (
    <DialogShell eyebrow={quote ? quote.code : 'Báo giá'} title="Chi tiết báo giá" onClose={onClose} maxWidth="max-w-2xl">
      <div className="space-y-4 p-5">
        {isLoading ? (
          <Skeleton className="h-52" />
        ) : isError || !quote ? (
          <Alert>{getErrorMessage(error)}</Alert>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={QUOTE_STATUS_TONE[quote.status] ?? 'neutral'}>{QUOTE_STATUS_VI[quote.status] ?? quote.status}</Badge>
              <span className="tabular text-xs text-ink-soft">{quote.patientMrn}</span>
              {quote.validUntil && <span className="text-xs text-ink-faint">hạn {quote.validUntil}</span>}
              {quote.convertedOrderCode && (
                <button type="button" className="text-xs text-accent underline" onClick={() => navigate('/thu-ngan')}>
                  Đã lên đơn {quote.convertedOrderCode}
                </button>
              )}
            </div>
            {quote.note && <p className="text-sm text-ink-soft">{quote.note}</p>}

            {/* Dòng báo giá */}
            <div className="plate overflow-hidden">
              {quote.lines.length > 0 ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-rule bg-surface-sunk text-left text-xs text-ink-soft">
                      <th className="px-3 py-2">Hạng mục</th>
                      <th className="px-3 py-2 text-right">SL</th>
                      <th className="px-3 py-2 text-right">Đơn giá</th>
                      <th className="px-3 py-2 text-right">Thành tiền</th>
                      {editable && canManage && <th className="w-10" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {quote.lines.map((l) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2">{l.name}</td>
                        <td className="tabular px-3 py-2 text-right">{l.qty}</td>
                        <td className="tabular px-3 py-2 text-right">{vnd(l.unitPriceVnd)}{l.discountVnd > 0 && <span className="block text-xs text-danger">−{vnd(l.discountVnd)}</span>}</td>
                        <td className="tabular px-3 py-2 text-right font-medium">{vnd(l.amountVnd)}</td>
                        {editable && canManage && (
                          <td className="px-2 text-right">
                            <button type="button" className="text-xs text-danger" onClick={async () => { try { refresh(await removeQuoteLine(quoteId, l.id)); } catch (e) { toast.error(getErrorMessage(e)); } }}>Xoá</button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState title="Chưa có hạng mục nào." icon={null} className="py-6" />
              )}
              <div className="flex items-center justify-between border-t border-rule bg-surface-sunk px-3 py-2 text-sm">
                <span className="field-label">Tổng báo giá</span>
                <span className="tabular text-lg font-semibold">{vnd(quote.totalVnd)}</span>
              </div>
            </div>

            {editable && canManage && <AddLineForm quoteId={quoteId} onAdded={refresh} />}

            {/* Hành động */}
            {canManage && quote.status !== 'converted' && (
              <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-4">
                {quote.status === 'draft' && <StatusBtn label="Gửi khách" onClick={() => setQuoteStatus(quoteId, 'sent')} refresh={refresh} />}
                {(quote.status === 'draft' || quote.status === 'sent') && <StatusBtn label="Khách đã chốt" onClick={() => setQuoteStatus(quoteId, 'accepted')} refresh={refresh} />}
                {quote.status !== 'rejected' && <StatusBtn label="Từ chối" variant="ghost" onClick={() => setQuoteStatus(quoteId, 'rejected')} refresh={refresh} />}
                <button type="button" className="text-xs text-ink-soft underline" onClick={() => printQuote(quote)}>In báo giá</button>
                {quote.status !== 'rejected' && quote.lines.length > 0 && (
                  <Button
                    className="ml-auto"
                    onClick={async () => {
                      try {
                        const { orderCode } = await convertQuote(quoteId);
                        toast.success(`Đã lên đơn ${orderCode} — sang Thu ngân để thu tiền`);
                        refresh(await fetchQuote(quoteId));
                      } catch (e) { toast.error(getErrorMessage(e)); }
                    }}
                  >
                    Chuyển thành đơn
                  </Button>
                )}
              </div>
            )}
            {canManage && quote.status === 'draft' && (
              <div className="pt-1">
                <button
                  type="button"
                  className="text-xs text-danger underline"
                  onClick={async () => {
                    if (!window.confirm('Xoá báo giá nháp này?')) return;
                    try { await deleteQuote(quoteId); toast.success('Đã xoá'); onChanged(); onClose(); } catch (e) { toast.error(getErrorMessage(e)); }
                  }}
                >
                  Xoá báo giá
                </button>
              </div>
            )}
            {quote.status !== 'converted' && canManage && <QuoteMeta quoteId={quoteId} quote={quote} onSaved={refresh} />}
          </>
        )}
      </div>
    </DialogShell>
  );
}

function StatusBtn({ label, variant, onClick, refresh }: { label: string; variant?: 'ghost'; onClick: () => Promise<Quote>; refresh: (q: Quote) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      className="h-8 px-3 text-xs"
      loading={busy}
      onClick={async () => { setBusy(true); try { refresh(await onClick()); } catch (e) { toast.error(getErrorMessage(e)); } finally { setBusy(false); } }}
    >
      {label}
    </Button>
  );
}

function AddLineForm({ quoteId, onAdded }: { quoteId: string; onAdded: (q: Quote) => void }) {
  const catalog = useQuery({ queryKey: ['billing-catalog'], queryFn: fetchCatalog });
  const [pick, setPick] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [discount, setDiscount] = useState('');
  const [busy, setBusy] = useState(false);

  const isFree = pick === 'free';

  async function submit() {
    setBusy(true);
    try {
      const body: Parameters<typeof addQuoteLine>[1] = {
        qty: Number(qty) || 1,
        discountVnd: discount ? Number(discount) : 0,
      };
      if (isFree) {
        if (!name.trim() || !price) { toast.error('Nhập tên và đơn giá'); setBusy(false); return; }
        body.name = name.trim();
        body.unitPriceVnd = Number(price);
      } else if (pick.startsWith('s:')) {
        body.serviceId = pick.slice(2);
      } else if (pick.startsWith('p:')) {
        body.packageId = pick.slice(2);
      } else { toast.error('Chọn hạng mục'); setBusy(false); return; }
      onAdded(await addQuoteLine(quoteId, body));
      setPick(''); setName(''); setPrice(''); setQty('1'); setDiscount('');
    } catch (e) { toast.error(getErrorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <div className="rounded-md border border-dashed border-rule-strong p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <select value={pick} onChange={(e) => setPick(e.target.value)} className={sel}>
          <option value="">— Chọn dịch vụ / gói —</option>
          {catalog.data && catalog.data.services.length > 0 && (
            <optgroup label="Dịch vụ">
              {catalog.data.services.map((s) => <option key={s.id} value={`s:${s.id}`}>{s.name} — {vnd(s.priceVnd)}</option>)}
            </optgroup>
          )}
          {catalog.data && catalog.data.packages.length > 0 && (
            <optgroup label="Gói liệu trình">
              {catalog.data.packages.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name} ({p.qty} {p.unit}) — {vnd(p.priceVnd)}</option>)}
            </optgroup>
          )}
          <option value="free">Nhập tự do…</option>
        </select>
        <Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} className="w-16" placeholder="SL" />
        <div className="w-32"><MoneyInput value={discount} onValueChange={setDiscount} placeholder="Giảm (₫)" /></div>
        <Button className="h-10" loading={busy} onClick={submit}>Thêm</Button>
      </div>
      {isFree && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên hạng mục" />
          <MoneyInput value={price} onValueChange={setPrice} placeholder="Đơn giá (₫)" />
        </div>
      )}
    </div>
  );
}

function QuoteMeta({ quoteId, quote, onSaved }: { quoteId: string; quote: Quote; onSaved: (q: Quote) => void }) {
  const [note, setNote] = useState(quote.note ?? '');
  const [validUntil, setValidUntil] = useState(quote.validUntil ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = note !== (quote.note ?? '') || validUntil !== (quote.validUntil ?? '');

  return (
    <div className="grid grid-cols-1 gap-2 border-t border-rule pt-4 sm:grid-cols-[1fr_auto_auto]">
      <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú" />
      <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="max-w-[10rem]" />
      <Button
        variant="ghost"
        className="h-10 px-3 text-xs"
        loading={busy}
        disabled={!dirty}
        onClick={async () => {
          setBusy(true);
          try { onSaved(await updateQuote(quoteId, { note: note.trim() || null, validUntil: validUntil || null })); toast.success('Đã lưu'); }
          catch (e) { toast.error(getErrorMessage(e)); } finally { setBusy(false); }
        }}
      >
        Lưu ghi chú
      </Button>
    </div>
  );
}

/** In báo giá: mở cửa sổ mới với bản in gọn (không PHI tên — chỉ mã bệnh nhân). */
function printQuote(quote: Quote) {
  const rows = quote.lines
    .map((l, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(l.name)}</td><td style="text-align:right">${l.qty}</td><td style="text-align:right">${l.unitPriceVnd.toLocaleString('vi-VN')}</td><td style="text-align:right">${l.discountVnd ? l.discountVnd.toLocaleString('vi-VN') : '—'}</td><td style="text-align:right">${l.amountVnd.toLocaleString('vi-VN')}</td></tr>`)
    .join('');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${quote.code}</title>
<style>body{font-family:system-ui,Arial,sans-serif;color:#111;padding:28px;max-width:720px;margin:auto}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}th,td{border:1px solid #ccc;padding:6px 8px}th{background:#f3f4f6;text-align:left}.tot{text-align:right;font-size:16px;font-weight:700;margin-top:12px}.muted{color:#666;font-size:12px}.sign{margin-top:48px;display:flex;justify-content:space-between}</style>
</head><body>
<h1>BÁO GIÁ LIỆU TRÌNH</h1>
<div class="muted">Mã: ${quote.code} · Mã bệnh nhân: ${quote.patientMrn ?? ''}${quote.validUntil ? ` · Hiệu lực đến: ${quote.validUntil}` : ''}</div>
${quote.note ? `<p>${escapeHtml(quote.note)}</p>` : ''}
<table><thead><tr><th>#</th><th>Hạng mục</th><th style="text-align:right">SL</th><th style="text-align:right">Đơn giá</th><th style="text-align:right">Giảm</th><th style="text-align:right">Thành tiền</th></tr></thead><tbody>${rows}</tbody></table>
<div class="tot">Tổng cộng: ${quote.totalVnd.toLocaleString('vi-VN')} ₫</div>
<div class="sign"><div>Nhân viên tư vấn<br/><br/>________________</div><div>Khách hàng xác nhận<br/><br/>________________</div></div>
</body></html>`;
  const w = window.open('', '_blank');
  if (!w) { toast.error('Trình duyệt chặn cửa sổ in'); return; }
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));
}
