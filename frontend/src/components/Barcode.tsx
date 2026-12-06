/**
 * Mã vạch Code 39 vẽ bằng SVG — không thêm thư viện. Dùng cho thẻ khách (mã hồ sơ MRN).
 * Code 39 đọc được bằng BarcodeDetector (format 'code_39') ở trang Quét mã. Ký tự hỗ trợ:
 * 0-9 A-Z và - . khoảng trắng $ / + %. Ký tự khác bị bỏ.
 */
const CODE39: Record<string, string> = {
  '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000',
  '4': '000110001', '5': '100110000', '6': '001110000', '7': '000100101',
  '8': '100100100', '9': '001100100', 'A': '100001001', 'B': '001001001',
  'C': '101001000', 'D': '000011001', 'E': '100011000', 'F': '001011000',
  'G': '000001101', 'H': '100001100', 'I': '001001100', 'J': '000011100',
  'K': '100000011', 'L': '001000011', 'M': '101000010', 'N': '000010011',
  'O': '100010010', 'P': '001010010', 'Q': '000000111', 'R': '100000110',
  'S': '001000110', 'T': '000010110', 'U': '110000001', 'V': '011000001',
  'W': '111000000', 'X': '010010001', 'Y': '110010000', 'Z': '011010000',
  '-': '010000101', '.': '110000100', ' ': '011000100', '$': '010101000',
  '/': '010100010', '+': '010001010', '%': '000101010', '*': '010010100',
};

export function Barcode({ value, height = 56, narrow = 2, className }: { value: string; height?: number; narrow?: number; className?: string }) {
  const wide = narrow * 3;
  const clean = value.toUpperCase().split('').filter((c) => CODE39[c] && c !== '*').join('');
  const chars = `*${clean}*`.split('');

  const rects: { x: number; w: number }[] = [];
  let x = 0;
  for (const ch of chars) {
    const pattern = CODE39[ch];
    if (!pattern) continue;
    for (let i = 0; i < 9; i += 1) {
      const w = pattern[i] === '1' ? wide : narrow;
      if (i % 2 === 0) rects.push({ x, w }); // phần tử chẵn là vạch đen
      x += w;
    }
    x += narrow; // khoảng trắng hẹp giữa các ký tự
  }
  const total = x;

  return (
    <svg className={className} width="100%" viewBox={`0 0 ${total} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Mã vạch ${clean}`}>
      <rect width={total} height={height} fill="#ffffff" />
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={0} width={r.w} height={height} fill="#000000" />
      ))}
    </svg>
  );
}
