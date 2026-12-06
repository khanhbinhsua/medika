import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchThreads, fetchThread, replyThread, noteThread, markThreadRead, linkThreadPatient,
  logCall, simulateFbInbound, CHANNEL_VI, CHANNEL_TONE, type InboxMessage,
} from '../lib/inbox';
import { fetchPatients, fullName } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

const CHANNELS = ['', 'facebook', 'call'] as const;
const selCls = 'h-10 w-full rounded border border-rule-strong bg-surface px-3 text-sm text-ink';

function fmtSeconds(s: number | null): string {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function InboxPage() {
  const canManage = useAuthStore((s) => s.can)('inbox:manage');
  const qc = useQueryClient();
  const [channel, setChannel] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [logging, setLogging] = useState(false);

  const threads = useQuery({ queryKey: ['inbox-threads', channel], queryFn: () => fetchThreads(channel || undefined) });
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['inbox-threads'] });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Hộp thư đa kênh"
        meta="Gộp Facebook Messenger và tổng đài vào một nơi — Zalo OA ở hộp thư riêng"
        action={canManage ? (
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setLogging(true)}>Ghi nhận cuộc gọi</Button>
            <Button variant="ghost" onClick={() => setSimulating(true)}>Mô phỏng tin FB</Button>
          </div>
        ) : undefined}
      />

      <div className="flex flex-wrap items-center gap-2">
        {CHANNELS.map((c) => (
          <button
            key={c || 'all'}
            type="button"
            onClick={() => setChannel(c)}
            className={cx('rounded-md border px-2.5 py-1 text-xs', channel === c ? 'border-accent text-accent' : 'border-rule-strong text-ink-soft hover:bg-surface-sunk')}
          >
            {c === '' ? 'Tất cả' : CHANNEL_VI[c]}
          </button>
        ))}
      </div>

      {threads.isError && <Alert>{getErrorMessage(threads.error)}</Alert>}
      <div className="grid gap-4 md:grid-cols-[320px_1fr]">
        <section className="plate overflow-hidden">
          {threads.isPending ? (
            <Skeleton className="h-64" />
          ) : threads.data && threads.data.length > 0 ? (
            <div className="divide-y divide-rule">
              {threads.data.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelected(t.id)}
                  className={cx('flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-surface-sunk', selected === t.id && 'bg-surface-sunk')}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge tone={CHANNEL_TONE[t.channel] ?? 'neutral'}>{CHANNEL_VI[t.channel] ?? t.channel}</Badge>
                      <span className="truncate font-medium">{t.displayName ?? t.externalId}</span>
                    </div>
                    <div className="text-[11px] text-ink-faint">{t.patientMrn ? `Hồ sơ ${t.patientMrn} · ` : ''}{new Date(t.lastMessageAt).toLocaleString('vi-VN')}</div>
                  </div>
                  {t.unread > 0 && <Badge tone="danger">{t.unread}</Badge>}
                </button>
              ))}
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-ink-soft">Chưa có hội thoại nào.</p>
          )}
        </section>

        <section className="min-h-[24rem]">
          {selected ? (
            <Thread key={selected} id={selected} canManage={canManage} onChanged={invalidate} />
          ) : (
            <div className="plate flex h-full items-center justify-center p-10 text-sm text-ink-soft">Chọn một hội thoại để xem.</div>
          )}
        </section>
      </div>

      {simulating && <SimulateDialog onClose={() => setSimulating(false)} onDone={(id) => { setSimulating(false); setChannel(''); setSelected(id); invalidate(); }} />}
      {logging && <LogCallDialog onClose={() => setLogging(false)} onDone={(id) => { setLogging(false); setChannel(''); setSelected(id); invalidate(); }} />}
    </div>
  );
}

function MessageRow({ m }: { m: InboxMessage }) {
  if (m.kind === 'call') {
    return (
      <div className="flex justify-center">
        <div className="rounded-full bg-surface-sunk px-3 py-1 text-xs text-ink-soft">
          📞 {m.content}
          {m.callSeconds != null && <span className="tabular"> · {fmtSeconds(m.callSeconds)}</span>}
          {m.recordingUrl && <> · <a href={m.recordingUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">ghi âm</a></>}
          <span className="ml-1 text-ink-faint">{new Date(m.createdAt).toLocaleString('vi-VN')}</span>
        </div>
      </div>
    );
  }
  if (m.kind === 'note') {
    return (
      <div className="flex justify-center">
        <div className="max-w-[85%] rounded-md border border-dashed border-rule-strong px-3 py-1.5 text-xs text-ink-soft">
          📝 Ghi chú nội bộ{m.sentByName ? ` · ${m.sentByName}` : ''}: <span className="text-ink">{m.content}</span>
        </div>
      </div>
    );
  }
  return (
    <div className={cx('flex', m.direction === 'out' ? 'justify-end' : 'justify-start')}>
      <div className={cx('max-w-[75%] rounded-lg px-3 py-1.5 text-sm', m.direction === 'out' ? 'bg-accent text-white' : 'bg-surface-sunk text-ink')}>
        <div className="whitespace-pre-wrap break-words">{m.content}</div>
        <div className={cx('mt-0.5 text-[10px]', m.direction === 'out' ? 'text-white/70' : 'text-ink-faint')}>
          {m.direction === 'out' && m.sentByName ? `${m.sentByName} · ` : ''}{new Date(m.createdAt).toLocaleString('vi-VN')}
        </div>
      </div>
    </div>
  );
}

function Thread({ id, canManage, onChanged }: { id: string; canManage: boolean; onChanged: () => void }) {
  const qc = useQueryClient();
  const thread = useQuery({ queryKey: ['inbox-thread', id], queryFn: () => fetchThread(id) });
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [linking, setLinking] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['inbox-thread', id] }); onChanged(); };

  useEffect(() => {
    if (thread.data && thread.data.unread > 0 && canManage) {
      void markThreadRead(id).then(refresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.data?.unread, id, canManage]);

  const send = useMutation({
    mutationFn: () => replyThread(id, text.trim()),
    onSuccess: () => { setText(''); refresh(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const addNote = useMutation({
    mutationFn: () => noteThread(id, note.trim()),
    onSuccess: () => { setNote(''); toast.success('Đã lưu ghi chú'); refresh(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const unlink = useMutation({
    mutationFn: () => linkThreadPatient(id, null),
    onSuccess: refresh,
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (thread.isError) return <Alert>{getErrorMessage(thread.error)}</Alert>;
  if (thread.isPending) return <Skeleton className="h-64 w-full" />;
  const t = thread.data;
  const isFacebook = t.channel === 'facebook';

  return (
    <div className="plate flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Badge tone={CHANNEL_TONE[t.channel] ?? 'neutral'}>{CHANNEL_VI[t.channel] ?? t.channel}</Badge>
            <span className="truncate font-medium">{t.displayName ?? t.externalId}</span>
          </div>
          <div className="text-[11px] text-ink-faint">
            {t.patientId && t.patientMrn ? (
              <>Hồ sơ <Link to={`/benh-nhan/${t.patientId}`} className="text-accent hover:underline">{t.patientMrn}</Link></>
            ) : 'Chưa liên kết hồ sơ'}
          </div>
        </div>
        {canManage && (
          t.patientId ? (
            <Button variant="ghost" className="h-7 px-2 text-xs" loading={unlink.isPending} onClick={() => unlink.mutate()}>Bỏ liên kết</Button>
          ) : (
            <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setLinking(true)}>Liên kết hồ sơ</Button>
          )
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {t.messages.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-soft">Chưa có tin nhắn.</p>
        ) : t.messages.map((m) => <MessageRow key={m.id} m={m} />)}
      </div>

      {canManage && (
        <div className="space-y-2 border-t border-rule p-3">
          {isFacebook ? (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Trả lời Facebook…" className="flex-1" />
              <Button type="submit" loading={send.isPending} disabled={!text.trim()}>Gửi</Button>
            </form>
          ) : (
            <p className="text-center text-[11px] text-ink-faint">Hội thoại tổng đài — ghi chú / log thêm cuộc gọi bên dưới.</p>
          )}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(); }}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú nội bộ (không gửi cho khách)…" className="flex-1" />
            <Button type="submit" variant="ghost" loading={addNote.isPending} disabled={!note.trim()}>Ghi chú</Button>
          </form>
        </div>
      )}

      {linking && <LinkDialog threadId={id} onClose={() => setLinking(false)} onDone={() => { setLinking(false); refresh(); }} />}
    </div>
  );
}

function LinkDialog({ threadId, onClose, onDone }: { threadId: string; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const results = useQuery({ queryKey: ['inbox-link-search', q], queryFn: () => fetchPatients({ page: 1, pageSize: 8, q: q.trim() }), enabled: q.trim().length >= 1 });
  const link = useMutation({
    mutationFn: (patientId: string) => linkThreadPatient(threadId, patientId),
    onSuccess: () => { toast.success('Đã liên kết hồ sơ'); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Hộp thư" title="Liên kết hồ sơ khách" onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-3 p-5">
        <Field label="Tìm khách (tên / MRN)"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nhập tên hoặc MRN…" /></Field>
        {q.trim().length >= 1 && (
          <div className="max-h-56 divide-y divide-rule overflow-y-auto rounded-md border border-rule">
            {results.isPending ? <div className="p-2 text-xs text-ink-soft">Đang tìm…</div>
              : results.data && results.data.data.length > 0 ? results.data.data.map((p) => (
                <button key={p.id} type="button" onClick={() => link.mutate(p.id)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-sunk">
                  <span className="font-medium">{fullName(p)}</span><span className="tabular text-xs text-ink-faint">{p.mrn}</span>
                </button>
              )) : <div className="p-2 text-xs text-ink-soft">Không tìm thấy.</div>}
          </div>
        )}
      </div>
    </DialogShell>
  );
}

function LogCallDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [phone, setPhone] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [seconds, setSeconds] = useState('');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => logCall({
      phone: phone.trim(),
      displayName: displayName.trim() || undefined,
      direction,
      seconds: seconds ? Number(seconds) : undefined,
      note: note.trim() || undefined,
    }),
    onSuccess: (t) => { toast.success('Đã ghi nhận cuộc gọi'); onDone(t.id); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Tổng đài" title="Ghi nhận cuộc gọi" onClose={onClose} maxWidth="max-w-md">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (phone.trim()) save.mutate(); }}>
        <p className="text-xs text-ink-soft">Gom cuộc gọi theo số điện thoại thành một hội thoại. Dùng khi tổng đài chưa nối webhook tự động.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Số điện thoại *"><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xx…" className="tabular" /></Field>
          <Field label="Hướng gọi">
            <select value={direction} onChange={(e) => setDirection(e.target.value as 'in' | 'out')} className={selCls}>
              <option value="in">Gọi đến</option>
              <option value="out">Gọi đi</option>
            </select>
          </Field>
          <Field label="Tên hiển thị"><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
          <Field label="Thời lượng (giây)"><Input inputMode="numeric" value={seconds} onChange={(e) => setSeconds(e.target.value.replace(/[^\d]/g, ''))} className="tabular" /></Field>
        </div>
        <Field label="Ghi chú nội dung cuộc gọi"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: hỏi giá liệu trình nám, hẹn gọi lại" /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={save.isPending} disabled={!phone.trim()}>Lưu cuộc gọi</Button>
        </div>
      </form>
    </DialogShell>
  );
}

function SimulateDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [psid, setPsid] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [text, setText] = useState('');
  const sim = useMutation({
    mutationFn: () => simulateFbInbound({ psid: psid.trim(), displayName: displayName.trim() || undefined, text: text.trim() }),
    onSuccess: (t) => { toast.success('Đã tạo tin đến (mô phỏng)'); onDone(t.id); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Dev / test" title="Mô phỏng tin Facebook đến" onClose={onClose} maxWidth="max-w-md">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (psid.trim() && text.trim()) sim.mutate(); }}>
        <p className="text-xs text-ink-soft">Tạo một tin Facebook đến giả để thử hộp thư khi chưa nối Graph API. Cùng PSID sẽ gộp vào một hội thoại.</p>
        <Field label="PSID *"><Input value={psid} onChange={(e) => setPsid(e.target.value)} placeholder="vd: fb_user_123" /></Field>
        <Field label="Tên hiển thị"><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
        <Field label="Nội dung *"><Input value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={sim.isPending} disabled={!psid.trim() || !text.trim()}>Tạo tin đến</Button>
        </div>
      </form>
    </DialogShell>
  );
}
