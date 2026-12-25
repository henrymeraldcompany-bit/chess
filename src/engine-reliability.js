// Retry transport and engine initialization, never the configured strength.
// Both game implementations use a fixed bot search budget, with bounded retries.
export const MAX_ENGINE_ATTEMPTS=3;
export const ENGINE_BOOT_TIMEOUT=25000;
export const ENGINE_READY_TIMEOUT=12000;
export const ENGINE_STOP_GRACE=5000;
export const engineRetryDelay=attempt=>attempt===1?500:1600;
export const engineSearchGrace=preset=>Math.max(8000,(preset.maxMs||3000));
export const browserSearchTimeout=preset=>Math.max(30000,ENGINE_BOOT_TIMEOUT+ENGINE_READY_TIMEOUT+(preset.maxMs||3000)+engineSearchGrace(preset)+ENGINE_STOP_GRACE+2000);
export const serverSearchTimeout=preset=>Math.max(18000,(preset.maxMs||3000)+15000);
export const serverLeaseTimeout=preset=>serverSearchTimeout(preset)+10000;
export const validLan=move=>typeof move==='string'&&/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move);
