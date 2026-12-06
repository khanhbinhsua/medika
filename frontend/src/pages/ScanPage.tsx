import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { findByMrn } from '../lib/patients';
import { getErrorMessage } from '../lib/api-client';
import { Alert, Button, Field, Input } from '../components/ui';
import { PageHeader } from '../components/PageHeader';

// BarcodeDetector chưa có trong lib.dom — khai báo tối giản kiểu đang dùng.
interface DetectedBarcode { rawValue: string; format: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
function getDetectorCtor(): BarcodeDetectorCtor | null {
  const w = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
  return w.BarcodeDetector ?? null;
}

export function ScanPage() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stoppedRef = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [looking, setLooking] = useState(false);
  const supported = getDetectorCtor() != null;

  async function openPatientByCode(raw: string) {
    const value = raw.trim();
    // Hỗ trợ cả QR chứa link hồ sơ lẫn mã vạch chứa MRN.
    const m = value.match(/benh-nhan\/([0-9a-fA-F-]{10,})/);
    if (m) { stop(); navigate(`/benh-nhan/${m[1]}`); return; }
    setLooking(true);
    try {
      const p = await findByMrn(value);
      if (p) { stop(); navigate(`/benh-nhan/${p.id}`); }
      else toast.error(`Không tìm thấy hồ sơ cho mã "${value}"`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setLooking(false);
    }
  }

  function stop() {
    stoppedRef.current = true;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }

  async function start() {
    setError(null);
    const Ctor = getDetectorCtor();
    if (!Ctor) { setError('Trình duyệt không hỗ trợ quét mã bằng camera — hãy nhập mã thủ công bên dưới.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      stoppedRef.current = false;
      setScanning(true);
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();

      const detector = new Ctor({ formats: ['qr_code', 'code_39', 'code_128', 'ean_13'] });
      const tick = async () => {
        if (stoppedRef.current) return;
        try {
          const found = await detector.detect(video);
          if (found.length > 0 && found[0]?.rawValue) {
            await openPatientByCode(found[0].rawValue);
            return;
          }
        } catch { /* khung lỗi — bỏ qua, thử khung sau */ }
        if (!stoppedRef.current) window.setTimeout(() => void tick(), 350);
      };
      void tick();
    } catch {
      setError('Không mở được camera. Kiểm tra quyền camera của trình duyệt (cần HTTPS hoặc localhost).');
      setScanning(false);
    }
  }

  useEffect(() => () => stop(), []);

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <PageHeader title="Quét mã khách" meta="Quét mã QR / mã vạch trên thẻ khách để mở nhanh hồ sơ" />

      {error && <Alert>{error}</Alert>}

      <section className="plate overflow-hidden">
        <div className="relative aspect-[4/3] bg-ink/90">
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
          {scanning && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-40 w-40 rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          )}
          {!scanning && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
              {supported ? 'Bấm "Bật camera" để quét' : 'Trình duyệt không hỗ trợ — nhập mã thủ công'}
            </div>
          )}
        </div>
        <div className="flex justify-center gap-2 p-3">
          {scanning ? (
            <Button variant="ghost" onClick={stop}>Dừng</Button>
          ) : (
            <Button onClick={() => void start()} disabled={!supported}>Bật camera</Button>
          )}
        </div>
      </section>

      <section className="plate space-y-3 p-4">
        <div className="field-label">Nhập mã thủ công</div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) void openPatientByCode(manual); }}>
          <Field label="Mã hồ sơ (MRN)"><Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="VD: BN-000123" /></Field>
          <Button type="submit" className="h-10" loading={looking} disabled={!manual.trim()}>Mở hồ sơ</Button>
        </form>
      </section>

      <p className="text-center text-xs text-ink-faint">Mã thẻ khách (mã vạch) có ở mục "Mã thẻ" trong từng hồ sơ bệnh nhân — in ra để quét.</p>
    </div>
  );
}
