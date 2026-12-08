import { createElement, useEffect } from 'react';

/**
 * Trợ lý ảo giọng nói ElevenLabs Conversational AI (giống fornix.vn).
 * Nhúng web component <elevenlabs-convai> + script embed; widget tự hiện nút
 * nổi góc phải, có giọng Việt thật chạy trên server ElevenLabs (không phụ
 * thuộc giọng cài sẵn trên máy khách như Web Speech API).
 *
 * "Bộ não" (câu trả lời, kiến thức, giọng, ngôn ngữ) cấu hình trong bảng điều
 * khiển ElevenLabs theo agent-id — không gọi backend của app.
 *
 * Lưu ý riêng tư: hội thoại của khách được gửi tới ElevenLabs (bên thứ ba).
 */

const SCRIPT_SRC = 'https://unpkg.com/@elevenlabs/convai-widget-embed';

export function ConvAIBot({ agentId }: { agentId: string }) {
  useEffect(() => {
    // Nạp script embed một lần duy nhất cho cả trang.
    if (document.querySelector(`script[src="${SCRIPT_SRC}"]`)) return;
    const s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.type = 'text/javascript';
    document.body.appendChild(s);
    // Không gỡ script khi unmount — tránh nạp lại nhiều lần nếu điều hướng qua lại.
  }, []);

  // Dùng createElement để khai báo custom element có dấu gạch nối mà không cần
  // bổ sung JSX.IntrinsicElements toàn cục.
  return createElement('elevenlabs-convai', { 'agent-id': agentId });
}
