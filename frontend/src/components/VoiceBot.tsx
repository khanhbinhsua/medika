import { useEffect, useMemo, useRef, useState } from 'react';
import { askBot } from '../lib/publicChatbot';
import { cx } from './ui';

// ── Kiểu tối giản cho Web Speech API (không có sẵn trong lib.dom) ─────────
interface SpeechRecognitionAlt {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
}
interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionAlt;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const GREETING = 'Xin chào! Mình là trợ lý ảo. Bạn muốn hỏi về dịch vụ, bảng giá hay cách đặt lịch? Bấm micro để nói, hoặc gõ câu hỏi nhé.';
const FALLBACK = 'Mình chưa chắc câu trả lời cho ý này. Bạn để lại họ tên & số điện thoại ở form đặt lịch, nhân viên sẽ gọi tư vấn miễn phí cho bạn nhé.';
const SUGGESTIONS = ['Bảng giá dịch vụ thế nào?', 'Mấy giờ mở cửa?', 'Có tư vấn trị mụn không?', 'Đặt lịch như thế nào?'];

interface Msg { role: 'user' | 'bot'; text: string }

export function VoiceBot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([{ role: 'bot', text: GREETING }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  // Máy không có giọng tiếng Việt → không đọc bằng giọng Anh, chỉ hiện nhắc.
  const [noViVoice, setNoViVoice] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionAlt | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  const speechSupported = useMemo(() => getRecognitionCtor() !== null, []);
  const ttsSupported = useMemo(() => typeof window !== 'undefined' && 'speechSynthesis' in window, []);

  // Cuộn xuống cuối khi có tin mới.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  // Dọn dẹp khi đóng / unmount: tắt nghe và dừng đọc.
  useEffect(() => {
    if (!open) {
      recognitionRef.current?.abort();
      setListening(false);
      if (ttsSupported) window.speechSynthesis.cancel();
    }
  }, [open, ttsSupported]);

  // Nạp danh sách giọng đọc. getVoices() thường rỗng ở lần gọi đầu vì trình
  // duyệt nạp bất đồng bộ → phải lắng nghe 'voiceschanged', nếu không sẽ không
  // tìm thấy giọng tiếng Việt và máy đọc tiếng Việt bằng giọng tiếng Anh.
  useEffect(() => {
    if (!ttsSupported) return;
    const load = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, [ttsSupported]);

  /** Tìm giọng tiếng Việt trong danh sách đã nạp (ưu tiên lang 'vi'). */
  function pickViVoice(): SpeechSynthesisVoice | null {
    const voices = voicesRef.current.length ? voicesRef.current : window.speechSynthesis.getVoices();
    return (
      voices.find((v) => v.lang?.toLowerCase().startsWith('vi')) ??
      voices.find((v) => /vietnam|việt|viet/i.test(v.name)) ??
      null
    );
  }

  function doSpeak(text: string, voice: SpeechSynthesisVoice) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'vi-VN';
    u.rate = 1.02;
    u.voice = voice;
    window.speechSynthesis.speak(u);
  }

  function speak(text: string) {
    if (!ttsSupported || muted) return;
    window.speechSynthesis.cancel();

    // Trả 'spoke' nếu đã đọc bằng giọng Việt, 'none' nếu giọng đã nạp mà không
    // có tiếng Việt, 'pending' nếu danh sách giọng chưa nạp xong.
    const attempt = (): 'spoke' | 'none' | 'pending' => {
      const live = window.speechSynthesis.getVoices();
      if (live.length) voicesRef.current = live;
      const vi = pickViVoice();
      if (vi) {
        setNoViVoice(false);
        doSpeak(text, vi);
        return 'spoke';
      }
      // Giọng đã nạp nhưng KHÔNG có tiếng Việt → không đọc bằng giọng Anh.
      if (live.length) {
        setNoViVoice(true);
        return 'none';
      }
      return 'pending';
    };

    if (attempt() !== 'pending') return;

    // Giọng chưa nạp: chờ 'voiceschanged' (hoặc một nhịp) rồi quyết định lại.
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (attempt() === 'pending') setNoViVoice(true);
    };
    window.speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
    window.setTimeout(finish, 400);
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || loading) return;
    stopListening();
    setInput('');
    setMessages((m) => [...m, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const { reply } = await askBot(q);
      const answer = reply && reply.trim() ? reply.trim() : FALLBACK;
      setMessages((m) => [...m, { role: 'bot', text: answer }]);
      speak(answer);
    } catch {
      const err = 'Xin lỗi, mình đang bận một chút. Bạn thử lại sau hoặc để lại số điện thoại ở form đặt lịch nhé.';
      setMessages((m) => [...m, { role: 'bot', text: err }]);
      speak(err);
    } finally {
      setLoading(false);
    }
  }

  function stopListening() {
    recognitionRef.current?.stop();
    setListening(false);
  }

  function toggleListen() {
    if (listening) {
      stopListening();
      return;
    }
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    if (ttsSupported) window.speechSynthesis.cancel();
    const rec = new Ctor();
    rec.lang = 'vi-VN';
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = '';
    rec.onresult = (e: SpeechResultEvent) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r) continue;
        const alt = r[0];
        if (!alt) continue;
        if (r.isFinal) finalText += alt.transcript;
        else interim += alt.transcript;
      }
      setInput((finalText + interim).trim());
    };
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) void send(finalText);
    };
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setInput('');
    setListening(true);
    rec.start();
  }

  function toggleMute() {
    setMuted((m) => {
      const next = !m;
      if (next && ttsSupported) window.speechSynthesis.cancel();
      return next;
    });
  }

  return (
    <div className="theme-spa fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <div className="rise flex h-[30rem] max-h-[75vh] w-[22rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-[1.25rem] border border-rule bg-surface shadow-[var(--shadow-3)]">
          {/* Header */}
          <div className="flex items-center gap-2.5 px-4 py-3 text-white" style={{ background: 'linear-gradient(135deg, rgb(164 78 108), rgb(126 54 82))' }}>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
              <BotFace />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-sm font-semibold">Trợ lý ảo</div>
              <div className="flex items-center gap-1 text-[11px] text-white/75">
                <span className={cx('h-1.5 w-1.5 rounded-full', listening ? 'animate-pulse bg-white' : 'bg-white/60')} />
                {listening ? 'Đang nghe…' : loading ? 'Đang trả lời…' : 'Trực tuyến'}
              </div>
            </div>
            {ttsSupported && (
              <button onClick={toggleMute} aria-label={muted ? 'Bật giọng nói' : 'Tắt giọng nói'} className="rounded-md p-1.5 text-white/80 hover:bg-white/15 hover:text-white">
                {muted ? <IconMuted /> : <IconSound />}
              </button>
            )}
            <button onClick={() => setOpen(false)} aria-label="Đóng" className="rounded-md p-1.5 text-white/80 hover:bg-white/15 hover:text-white">
              <IconClose />
            </button>
          </div>

          {/* Tin nhắn */}
          <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto bg-surface-sunk/40 px-3 py-3">
            {messages.map((m, i) => (
              <div key={i} className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div
                  className={cx(
                    'max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed',
                    m.role === 'user'
                      ? 'rounded-br-sm bg-accent text-white'
                      : 'rounded-bl-sm border border-rule bg-surface text-ink',
                  )}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="flex items-center gap-1 rounded-2xl rounded-bl-sm border border-rule bg-surface px-3 py-2.5">
                  <Dot /> <Dot delay="0.15s" /> <Dot delay="0.3s" />
                </div>
              </div>
            )}

            {/* Gợi ý nhanh — chỉ hiện khi hội thoại còn ngắn */}
            {messages.length <= 1 && !loading && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => void send(s)}
                    className="rounded-full border border-accent/40 bg-accent-wash px-3 py-1.5 text-xs text-accent-deep transition-colors hover:bg-accent hover:text-white"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Nhắc khi máy không có giọng tiếng Việt */}
          {noViVoice && !muted && (
            <div className="flex items-start gap-2 border-t border-rule bg-surface-sunk px-3 py-2 text-[11px] leading-snug text-ink-soft">
              <IconInfo />
              <span>
                Máy chưa có giọng tiếng Việt nên bot chưa đọc được — bạn vẫn xem câu trả lời bằng chữ.
                Cài giọng Việt trong Windows (Settings → Speech) hoặc mở bằng điện thoại để nghe.
              </span>
            </div>
          )}

          {/* Soạn */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="flex items-center gap-2 border-t border-rule bg-surface px-3 py-2.5"
          >
            {speechSupported && (
              <button
                type="button"
                onClick={toggleListen}
                aria-label={listening ? 'Dừng nghe' : 'Nói'}
                className={cx(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors',
                  listening ? 'animate-pulse border-transparent bg-accent text-white' : 'border-rule-strong bg-surface text-ink-soft hover:border-accent hover:text-accent',
                )}
              >
                <IconMic />
              </button>
            )}
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Đang nghe… nói đi bạn' : 'Nhập câu hỏi…'}
              className="input-focus h-10 w-full rounded-full border border-rule-strong bg-surface px-4 text-sm text-ink placeholder:text-ink-faint"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Gửi"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-[filter] hover:brightness-110 disabled:opacity-40"
            >
              <IconSend />
            </button>
          </form>
        </div>
      )}

      {/* Nút nổi */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Thu gọn trợ lý' : 'Mở trợ lý ảo'}
        className="flex h-14 w-14 items-center justify-center rounded-full text-white shadow-[var(--shadow-3)] transition-transform hover:scale-105 active:scale-95"
        style={{ background: 'linear-gradient(135deg, rgb(164 78 108), rgb(126 54 82))' }}
      >
        {open ? <IconChevron /> : <BotFace size={26} />}
      </button>
    </div>
  );
}

// ── Icon ────────────────────────────────────────────────────────────────

function BotFace({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="7.5" width="16" height="11" rx="3" />
      <path d="M12 3v3" />
      <circle cx="12" cy="3" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12.5" r="1.1" fill="currentColor" stroke="none" />
      <path d="M9.5 15.5h5" />
    </svg>
  );
}
function IconMic() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
    </svg>
  );
}
function IconSend() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12 20 4l-4 16-4-7-8-1z" />
    </svg>
  );
}
function IconClose() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
function IconChevron() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
function IconSound() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8 8 0 0 1 0 12" />
    </svg>
  );
}
function IconMuted() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9H4zM16 9l5 6M21 9l-5 6" />
    </svg>
  );
}
function IconInfo() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-warn" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <circle cx="12" cy="7.75" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
function Dot({ delay = '0s' }: { delay?: string }) {
  return <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-faint" style={{ animationDelay: delay }} />;
}
