import { runAutomation } from '../modules/care-automation/care-automation.service.js';
import { initCrypto } from '../crypto/field-encryption.js';
import { closeDatabase } from '../db/index.js';
import { logger } from '../config/logger.js';

/**
 * Điểm vào cho cron / scheduler: chạy mọi luật CSKH tự động đang bật rồi thoát.
 * Production: chạy 1 lần/ngày (sinh nhật, tái khám, ngủ đông, hậu điều trị).
 * Dev/thủ công: `npm run care:dispatch`.
 */
async function main() {
  await initCrypto();
  const results = await runAutomation();
  logger.info({ rules: results.length, totalSent: results.reduce((a, r) => a + r.sent, 0) }, 'dispatch-care-automation hoàn tất');
}

main()
  .then(() => closeDatabase())
  .then(() => process.exit(0))
  .catch(async (err) => {
    logger.error({ err }, 'dispatch-care-automation thất bại');
    await closeDatabase();
    process.exit(1);
  });
