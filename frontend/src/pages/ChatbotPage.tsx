import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  fetchChatbotSettings, saveChatbotSettings, fetchFaqs, createFaq, updateFaq, deleteFaq,
  testChatbot, SOURCE_VI, type Faq, type ChatbotPreview,
} from '../lib/chatbot';
import { getErrorMessage } from '../lib/api-client';
import { useAuthStore } from '../stores/auth.store';
import { Alert, Badge, Button, Field, Input, Skeleton } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { DialogShell } from '../components/DialogShell';

export function ChatbotPage() {
  const canManage = useAuthStore((s) => s.can)('chatbot:manage');
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['chatbot-settings'], queryFn: fetchChatbotSettings });
  const faqs = useQuery({ queryKey: ['chatbot-faqs'], queryFn: fetchFaqs });
  const [editing, setEditing] = useState<Faq | 'new' | null>(null);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Chatbot tự trả lời"
        meta="Tự đáp tin nhắn Facebook ở Hộp thư đa kênh theo kịch bản từ khoá — chưa cần AI."
      />

      <Alert tone="warn">
        Bot gắn vào <b>tin Facebook đến</b> ở Hộp thư đa kênh: khi tin khớp từ khoá, hệ thống tự gửi câu trả lời
        (hiển thị là tin gửi đi, không gắn nhân viên). Trả lời theo kịch bản — có sẵn chỗ cắm AI sau.
      </Alert>

      {/* Cấu hình chung */}
      {settings.isError ? (
        <Alert>{getErrorMessage(settings.error)}</Alert>
      ) : settings.isPending ? (
        <Skeleton className="h-28 w-full" />
      ) : (
        <SettingsCard settings={settings.data!} canManage={canManage} onSaved={() => void settings.refetch()} />
      )}

      {canManage && <TestBotCard />}

      {/* Kịch bản FAQ */}
      <section className="plate overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-rule bg-surface-sunk px-4 py-2">
          <h2 className="field-label">Kịch bản Hỏi — Đáp</h2>
          {canManage && <Button className="h-7 px-3 text-xs" onClick={() => setEditing('new')}>+ Thêm câu hỏi</Button>}
        </div>
        {faqs.isPending ? (
          <div className="p-4"><Skeleton className="h-24" /></div>
        ) : faqs.data && faqs.data.length > 0 ? (
          <div className="divide-y divide-rule">
            {faqs.data.map((f) => (
              <div key={f.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-ink">{f.label}</span>
                    {!f.active && <Badge tone="neutral">Tắt</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-faint">Từ khoá: <span className="text-ink-soft">{f.keywords}</span></div>
                  <div className="mt-0.5 line-clamp-2 text-xs text-ink-soft">↳ {f.answer}</div>
                </div>
                {canManage && (
                  <button type="button" className="shrink-0 text-xs text-accent hover:underline" onClick={() => setEditing(f)}>Sửa</button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-ink-soft">Chưa có câu hỏi nào. Thêm để bot biết cách trả lời.</p>
        )}
      </section>

      {editing && (
        <FaqDialog
          faq={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void qc.invalidateQueries({ queryKey: ['chatbot-faqs'] }); }}
        />
      )}
    </div>
  );
}

function SettingsCard({ settings, canManage, onSaved }: { settings: import('../lib/chatbot').ChatbotSettings; canManage: boolean; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [replyUnmatched, setReplyUnmatched] = useState(settings.replyUnmatched);
  const [fallback, setFallback] = useState(settings.fallbackMessage ?? '');
  const [aiEnabled, setAiEnabled] = useState(settings.aiEnabled);
  const [aiPrompt, setAiPrompt] = useState(settings.aiSystemPrompt ?? '');
  const [aiKey, setAiKey] = useState('');
  const [aiModel, setAiModel] = useState(settings.aiModel ?? '');
  const canUseAi = settings.aiConfigured || aiKey.trim().length > 0;

  const save = useMutation({
    mutationFn: () => saveChatbotSettings({
      enabled, replyUnmatched, fallbackMessage: fallback.trim() || null,
      aiEnabled, aiSystemPrompt: aiPrompt.trim() || null,
      ...(aiKey.trim() ? { aiApiKey: aiKey.trim() } : {}),
      aiModel: aiModel.trim() || null,
    }),
    onSuccess: () => { toast.success('Đã lưu cấu hình bot'); setAiKey(''); onSaved(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <section className="plate space-y-3 p-4">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={!canManage} className="h-4 w-4 accent-[rgb(var(--accent))]" />
        <span className="font-medium">Bật trả lời tự động</span>
        <Badge tone={settings.enabled ? 'ok' : 'neutral'}>{settings.enabled ? 'Đang chạy' : 'Đang tắt'}</Badge>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={replyUnmatched} onChange={(e) => setReplyUnmatched(e.target.checked)} disabled={!canManage} className="h-4 w-4 accent-[rgb(var(--accent))]" />
        Gửi câu mặc định khi không khớp từ khoá
      </label>
      <Field label="Câu trả lời mặc định">
        <Input value={fallback} onChange={(e) => setFallback(e.target.value)} disabled={!canManage || !replyUnmatched} placeholder="VD: Cảm ơn bạn đã nhắn, nhân viên sẽ phản hồi sớm nhất!" />
      </Field>

      {/* AI (Claude) — khi không khớp FAQ, bot dùng AI trả lời */}
      <div className="rounded-md border border-rule bg-surface-sunk p-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} disabled={!canManage || !canUseAi} className="h-4 w-4 accent-[rgb(var(--accent))]" />
          <span className="font-medium">Dùng AI (Claude) khi không khớp FAQ</span>
          <Badge tone={settings.aiConfigured ? 'ok' : 'warn'}>{settings.aiConfigured ? 'Đã có khoá' : 'Chưa có khoá'}</Badge>
        </label>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Field label={settings.hasAiKey ? 'Khoá API Claude (đã lưu — nhập để thay)' : 'Khoá API Claude'} hint={settings.aiConfigured && !settings.hasAiKey ? 'Đang dùng khoá từ env' : undefined}>
            <Input type="password" value={aiKey} onChange={(e) => setAiKey(e.target.value)} disabled={!canManage} placeholder={settings.hasAiKey ? '••••••' : 'sk-ant-...'} autoComplete="off" />
          </Field>
          <Field label="Model" hint="Để trống dùng mặc định (claude-opus-5-5)">
            <Input value={aiModel} onChange={(e) => setAiModel(e.target.value)} disabled={!canManage} placeholder="claude-opus-5-5 / claude-haiku-5-5" />
          </Field>
        </div>
        <Field label="Hướng dẫn / tính cách cho AI (tuỳ chọn)">
          <textarea
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            disabled={!canManage || !aiEnabled}
            rows={3}
            className="input-focus w-full rounded-md border border-rule-strong bg-surface px-3 py-2 text-sm text-ink disabled:opacity-60"
            placeholder="VD: Bạn là lễ tân spa ABC, xưng hô thân thiện, không tư vấn y khoa, hẹn khách để nhân viên gọi lại."
          />
        </Field>
        <p className="mt-1 text-xs text-ink-faint">Khoá lưu mã hoá, không hiển thị lại. AI chỉ nhận nội dung tin của khách + các câu trả lời FAQ làm kiến thức — không gửi hồ sơ bệnh nhân.</p>
      </div>

      {canManage && (
        <div className="flex justify-end">
          <Button className="h-8 px-4 text-xs" loading={save.isPending} onClick={() => save.mutate()}>Lưu cấu hình</Button>
        </div>
      )}
    </section>
  );
}

function TestBotCard() {
  const [text, setText] = useState('');
  const [result, setResult] = useState<ChatbotPreview | null>(null);
  const run = useMutation({
    mutationFn: () => testChatbot(text.trim()),
    onSuccess: (r) => setResult(r),
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  return (
    <section className="plate space-y-3 p-4">
      <div className="field-label">Thử bot</div>
      <p className="text-xs text-ink-soft">Gõ một câu như khách hỏi để xem bot trả lời thế nào — chạy cả khi chưa bật trả lời tự động.</p>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run.mutate(); }}>
        <Field label="Tin khách"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="VD: cho hỏi giá trị nám" /></Field>
        <Button type="submit" className="h-10" loading={run.isPending} disabled={!text.trim()}>Thử</Button>
      </form>
      {result && (
        <div className="rounded-md border border-rule bg-surface-sunk p-3 text-sm">
          <Badge tone={result.source === 'none' ? 'neutral' : result.source === 'ai' ? 'accent' : 'ok'}>{SOURCE_VI[result.source] ?? result.source}</Badge>
          <p className="mt-2 whitespace-pre-wrap text-ink">{result.reply ?? 'Bot sẽ không tự trả lời tin này — chuyển nhân viên xử lý.'}</p>
        </div>
      )}
    </section>
  );
}

function FaqDialog({ faq, onClose, onSaved }: { faq: Faq | null; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(faq?.label ?? '');
  const [keywords, setKeywords] = useState(faq?.keywords ?? '');
  const [answer, setAnswer] = useState(faq?.answer ?? '');
  const [active, setActive] = useState(faq?.active ?? true);

  const save = useMutation({
    mutationFn: () => faq
      ? updateFaq(faq.id, { label: label.trim(), keywords: keywords.trim(), answer: answer.trim(), active })
      : createFaq({ label: label.trim(), keywords: keywords.trim(), answer: answer.trim(), active }),
    onSuccess: () => { toast.success('Đã lưu'); onSaved(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => deleteFaq(faq!.id),
    onSuccess: () => { toast.success('Đã xoá'); onSaved(); },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const valid = label.trim() && keywords.trim() && answer.trim();

  return (
    <DialogShell eyebrow="Chatbot" title={faq ? 'Sửa câu hỏi' : 'Thêm câu hỏi'} onClose={onClose} maxWidth="max-w-lg">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
        <Field label="Tên câu hỏi *"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: Hỏi giờ mở cửa" /></Field>
        <Field label="Từ khoá * (cách nhau bằng dấu phẩy)" hint="Khớp không phân biệt hoa thường & dấu. VD: giờ mở cửa, mấy giờ, open">
          <Input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="giờ mở cửa, mấy giờ" />
        </Field>
        <Field label="Câu trả lời *">
          <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3}
            className="input-focus w-full rounded-md border border-rule-strong bg-surface px-3 py-2 text-sm text-ink" placeholder="VD: Spa mở cửa 8h30–20h hằng ngày ạ." />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
          Đang dùng
        </label>
        <div className="flex items-center justify-between gap-2">
          {faq ? (
            <button type="button" className="text-xs text-danger hover:underline" onClick={() => window.confirm('Xoá câu hỏi này?') && remove.mutate()}>Xoá</button>
          ) : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Huỷ</Button>
            <Button type="submit" loading={save.isPending} disabled={!valid}>Lưu</Button>
          </div>
        </div>
      </form>
    </DialogShell>
  );
}
