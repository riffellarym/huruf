// Web push keys. From VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY when set; otherwise the server makes a pair
// once and keeps it in the database, so reminders work without any setup.
import * as webpush from "web-push";
import { getPool } from "./accounts";
import { logger } from "./logger";

type Keys = { publicKey: string; privateKey: string };
let keys: Keys | null = null;
let loading: Promise<Keys | null> | null = null;

export function vapidKeysSync() {
  const pub = process.env["VAPID_PUBLIC_KEY"]?.trim();
  const priv = process.env["VAPID_PRIVATE_KEY"]?.trim();
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  return keys;
}

export async function loadVapidKeys(): Promise<Keys | null> {
  const env = vapidKeysSync();
  if (env) return env;
  if (!loading) {
    loading = (async () => {
      const pool = await getPool();
      if (!pool) return null;
      await pool.query(`CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value jsonb NOT NULL)`);
      const { rows } = await pool.query(`SELECT value FROM app_settings WHERE key = 'vapid'`);
      if (rows[0]) {
        keys = rows[0].value as { publicKey: string; privateKey: string };
        return keys;
      }
      const made = webpush.generateVAPIDKeys();
      // if two instances race, keep whichever was stored first
      await pool.query(`INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(made)]);
      const { rows: again } = await pool.query(`SELECT value FROM app_settings WHERE key = 'vapid'`);
      keys = again[0].value as { publicKey: string; privateKey: string };
      logger.info("Created web push keys");
      return keys;
    })().catch((err) => {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Could not load web push keys");
      loading = null;
      return null;
    });
  }
  return loading;
}

let configuredFor: string | null = null;
export async function configureWebPush(): Promise<boolean> {
  const k = await loadVapidKeys();
  if (!k) return false;
  if (configuredFor !== k.publicKey) {
    webpush.setVapidDetails("mailto:reminders@huruf.app", k.publicKey, k.privateKey);
    configuredFor = k.publicKey;
  }
  return true;
}
