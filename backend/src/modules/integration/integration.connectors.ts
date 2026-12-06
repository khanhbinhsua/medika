import type { IntegrationSystem } from '../../db/types.js';

export interface ConnectorConfig { baseUrl: string; apiKey: string | null }
export interface ConnectorResult { ok: boolean; message: string }

export interface Connector {
  /** Kiểm tra kết nối — connector thật sẽ gọi endpoint health/metadata của hệ thống. */
  ping(cfg: ConnectorConfig): Promise<ConnectorResult>;
}

/**
 * Connector MOCK: chưa nối chuẩn thật (HL7/FHIR/DICOM/REST của ERP). Chỉ xác nhận có cấu hình
 * endpoint để khung chạy end-to-end. Thay bằng connector thật cho từng hệ thống khi triển khai,
 * không đổi phần còn lại của khung.
 */
class MockConnector implements Connector {
  constructor(private readonly system: IntegrationSystem) {}
  async ping(cfg: ConnectorConfig): Promise<ConnectorResult> {
    if (!cfg.baseUrl) return { ok: false, message: 'Chưa cấu hình endpoint' };
    return { ok: true, message: `Kết nối thử (mock) tới ${this.system.toUpperCase()} tại ${cfg.baseUrl} — khung sẵn sàng, chờ connector thật.` };
  }
}

export function getConnector(system: IntegrationSystem): Connector {
  // Nơi cắm connector thật theo từng hệ thống sau này (switch theo system).
  return new MockConnector(system);
}
