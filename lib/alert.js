/* Tells the developer when a bill-reading model fails, by posting to ALERT_URL (an ntfy topic).
   The app hides these failures behind the next model or the offline reader, so nobody would notice otherwise.
   An alert names the model and the kind of failure only: never the bill, nor the provider's raw error text. */
const QUIET_MS = 3_600_000;      // one alert per model and kind of failure per hour

const REASONS = {
  400: 'rejected the request', 401: 'refused the API key', 402: 'is out of credit', 403: 'refused access',
  404: 'is no longer available', 429: 'is rate limited',
};
function reason(error) {
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'took too long';
  const code = Number(error.status);
  if (code) return `${REASONS[code] || 'returned an error'} (${code})`;
  return 'could not be reached or gave an unusable answer';
}

/* True if this alert has not been sent in the last hour. One statement, so two scans at once cannot both claim it. */
async function claim(DB, key, now) {
  await DB.prepare('CREATE TABLE IF NOT EXISTS alerts (key TEXT PRIMARY KEY, at INTEGER NOT NULL)').run();
  const res = await DB.prepare('INSERT INTO alerts (key, at) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET at = ?2 WHERE at <= ?3')
    .bind(key, now, now - QUIET_MS).run();
  return res.meta.changes > 0;
}

async function notify(env, text) {
  if (!env.ALERT_URL) return;
  let claimed = false;
  try {
    // If the database is down, a repeated alert is better than none.
    if (env.DB) {
      try { claimed = await claim(env.DB, text, Date.now()); if (!claimed) return; }
      catch (e) { console.error('alert limit failed:', e.message); }
    }
    const res = await fetch(env.ALERT_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { Title: 'Split the Bill: scanning problem', Priority: 'high', Tags: 'warning' },
      body: text,
    });
    if (!res.ok) throw new Error(`alert service answered ${res.status}`);
  } catch (e) {
    console.error('alert failed:', e.message);
    // Not delivered, so let the next failure try again.
    if (claimed) await env.DB.prepare('DELETE FROM alerts WHERE key = ?').bind(text).run().catch(() => {});
  }
}

export const alertModelFailed = (env, model, error) =>
  notify(env, `${model === env.CHEAP_MODEL ? 'First-read' : 'Strong'} model ${model} ${reason(error)}.`);
export const alertNoKey = (env) => notify(env, 'OPENROUTER_API_KEY is missing, so every scan uses the offline reader.');
