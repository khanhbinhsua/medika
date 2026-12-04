import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchConversations, fetchConversation, replyConversation, markConversationRead, linkConversationPatient, simulateInbound,
} from '../lib/zalo';
import { fetchPatients, fullName } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton, cx } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

export function ZaloInboxPage() {
  const canManage = useAuthStore((s) => s.can)('zalo:manage');
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const conversations = useQuery({ queryKey: ['zalo-conversations'], queryFn: fetchConversations });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Hộp thư Zalo OA"
        meta="Chat 2 chiều với khách qua Official Account"
        action={canManage ? <Button variant="ghost" onClick={() => setSimulating(true)}>Mô phỏng tin đến</Button> : undefined}
      />
      {conversations.isError && <Alert>{getErrorMessage(conversations.error)}</Alert>}
      <div className="grid gap-4 md:grid-cols-[320px_1fr]">
        <section className="plate overflow-hidden">
          {conversations.isPending ? (
            <Skeleton className="h-64" />
          ) : conversations.data && conversations.data.length > 0 ? (
            <div className="divide-y divide-rule">
              {conversations.data.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelected(c.id)}
                  className={cx('flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-surface-sunk', selected === c.id && 'bg-surface-sunk')}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{c.displayName ?? c.oaUserId}</div>
                    <div className="text-[11px] text-ink-faint">{c.patientMrn ? `Hồ sơ ${c.patientMrn} · ` : ''}{new Date(c.lastMessageAt).toLocaleString('vi-VN')}</div>
                  </div>
                  {c.unread > 0 && <Badge tone="danger">{c.unread}</Badge>}
                </button>
              ))}
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-ink-soft">Chưa có hội thoại nào.</p>
          )}
        </section>

        <section className="min-h-[24rem]">
          {selected ? (
            <Thread
              key={selected}
              id={selected}
              canManage={canManage}
              onChanged={() => void qc.invalidateQueries({ queryKey: ['zalo-conversations'] })}
            />
          ) : (
            <div className="plate flex h-full items-center justify-center p-10 text-sm text-ink-soft">Chọn một hội thoại để xem.</div>
          )}
        </section>
      </div>

      {simulating && <SimulateDialog onClose={() => setSimulating(false)} onDone={(id) => { setSimulating(false); setSelected(id); void qc.invalidateQueries({ queryKey: ['zalo-conversations'] }); }} />}
    </div>
  );
}

function Thread({ id, canManage, onChanged }: { id: string; canManage: boolean; onChanged: () => void }) {
  const qc = useQueryClient();
  const conv = useQuery({ queryKey: ['zalo-conversation', id], queryFn: () => fetchConversation(id) });
  const [text, setText] = useState('');
  const [linking, setLinking] = useState(false);

  // Đánh dấu đã đọc khi mở hội thoại có tin chưa đọc.
  useEffect(() => {
    if (conv.data && conv.data.unread > 0 && canManage) {
      void markConversationRead(id).then(() => { void qc.invalidateQueries({ queryKey: ['zalo-conversation', id] }); onChanged(); });
    }
  }, [conv.data, id, canManage, qc, onChanged]);

  const send = useMutation({
    mutationFn: () => replyConversation(id, text.trim()),
    onSuccess: () => { setText(''); void qc.invalidateQueries({ queryKey: ['zalo-conversation', id] }); onChanged(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const unlink = useMutation({
    mutationFn: () => linkConversationPatient(id, null),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['zalo-conversation', id] }); onChanged(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (conv.isError) return <Alert>{getErrorMessage(conv.error)}</Alert>;
  if (conv.isPending) return <Skeleton className="h-64 w-full" />;
  const c = conv.data;

  return (
    <div className="plate flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate font-medium">{c.displayName ?? c.oaUserId}</div>
          <div className="text-[11px] text-ink-faint">
            {c.patientId && c.patientMrn ? (
              <>Hồ sơ <Link to={`/benh-nhan/${c.patientId}`} className="text-accent hover:underline">{c.patientMrn}</Link></>
            ) : 'Chưa liên kết hồ sơ'}
          </div>
        </div>
        {canManage && (
          c.patientId ? (
            <Button variant="ghost" className="h-7 px-2 text-xs" loading={unlink.isPending} onClick={() => unlink.mutate()}>Bỏ liên kết</Button>
          ) : (
            <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => setLinking(true)}>Liên kết hồ sơ</Button>
          )
        )}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {c.messages.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-soft">Chưa có tin nhắn.</p>
        ) : c.messages.map((m) => (
          <div key={m.id} className={cx('flex', m.direction === 'out' ? 'justify-end' : 'justify-start')}>
            <div className={cx('max-w-[75%] rounded-lg px-3 py-1.5 text-sm', m.direction === 'out' ? 'bg-accent text-white' : 'bg-surface-sunk text-ink')}>
              <div className="whitespace-pre-wrap break-words">{m.content}</div>
              <div className={cx('mt-0.5 text-[10px]', m.direction === 'out' ? 'text-white/70' : 'text-ink-faint')}>
                {m.direction === 'out' && m.sentByName ? `${m.sentByName} · ` : ''}{new Date(m.createdAt).toLocaleString('vi-VN')}
              </div>
            </div>
          </div>
        ))}
      </div>

      {canManage && (
        <form className="flex gap-2 border-t border-rule p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nhập trả lời…" className="flex-1" />
          <Button type="submit" loading={send.isPending} disabled={!text.trim()}>Gửi</Button>
        </form>
      )}

      {linking && <LinkDialog conversationId={id} onClose={() => setLinking(false)} onDone={() => { setLinking(false); void qc.invalidateQueries({ queryKey: ['zalo-conversation', id] }); onChanged(); }} />}
    </div>
  );
}

function LinkDialog({ conversationId, onClose, onDone }: { conversationId: string; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const results = useQuery({ queryKey: ['zalo-link-search', q], queryFn: () => fetchPatients({ page: 1, pageSize: 8, q: q.trim() }), enabled: q.trim().length >= 1 });
  const link = useMutation({
    mutationFn: (patientId: string) => linkConversationPatient(conversationId, patientId),
    onSuccess: () => { toast.success('Đã liên kết hồ sơ'); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Zalo OA" title="Liên kết hồ sơ khách" onClose={onClose} maxWidth="max-w-md">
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

function SimulateDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [oaUserId, setOaUserId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [text, setText] = useState('');
  const sim = useMutation({
    mutationFn: () => simulateInbound({ oaUserId: oaUserId.trim(), displayName: displayName.trim() || undefined, text: text.trim() }),
    onSuccess: (c) => { toast.success('Đã tạo tin đến (mô phỏng)'); onDone(c.id); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <DialogShell eyebrow="Dev / test" title="Mô phỏng tin nhắn đến" onClose={onClose} maxWidth="max-w-md">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (oaUserId.trim() && text.trim()) sim.mutate(); }}>
        <p className="text-xs text-ink-soft">Tạo một tin đến giả để thử hộp thư khi chưa nối Zalo OA thật. Khách cùng OA user id sẽ gộp vào một hội thoại.</p>
        <Field label="OA user id *"><Input value={oaUserId} onChange={(e) => setOaUserId(e.target.value)} placeholder="vd: user_123" /></Field>
        <Field label="Tên hiển thị"><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
        <Field label="Nội dung *"><Input value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button type="submit" loading={sim.isPending} disabled={!oaUserId.trim() || !text.trim()}>Tạo tin đến</Button>
        </div>
      </form>
    </DialogShell>
  );
}
