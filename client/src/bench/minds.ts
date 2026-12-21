/**
 * The behaviour lab's line to the real minds: the same Jev and Haiku that answer the world's beings
 * (worker/thinker.mjs), reached through the live database. The page writes its question with the
 * `muse` reducer under a nonce of its own, the thinker answers it under the bench's own daily caps,
 * and the page reads its row back by that nonce. Nothing here touches the world.
 */
import type { Question } from '@sim';

export type Want = 'ladder' | 'jev' | 'haiku';

/** What the thinker sends back: an answer from one rung of the ladder, or why there is none. */
export interface MindReply {
  choice?: string;
  sure?: number;
  rung?: number;
  mind?: string;
  note?: string;
  /** The decision model's whole spread, by option key. */
  probs?: Record<string, number>;
  /** When the language model answered after an unsure decision model: what the decision model had said. */
  jev?: { choice: string; sure: number; probs?: Record<string, number> };
  tokens?: number;
  ms?: number;
  error?: string;
}

const server = import.meta.env.VITE_SPACETIME_URL as string | undefined;
const db = (import.meta.env.VITE_SPACETIME_DB as string | undefined) ?? 'continuum';
const base = server ? server.replace(/^ws/, 'http').replace(/\/$/, '') : undefined;

/** Whether this build knows where the minds are. */
export const mindsReachable = () => base !== undefined;

let token: Promise<string> | undefined;
async function identity(): Promise<string> {
  token ??= (async () => {
    const r = await fetch(`${base}/v1/identity`, { method: 'POST' });
    if (!r.ok) throw new Error(`could not get an identity from the database (HTTP ${r.status})`);
    return ((await r.json()) as { token: string }).token;
  })();
  try { return await token; } catch (e) { token = undefined; throw e; }
}

async function call(reducer: string, args: unknown[]) {
  const r = await fetch(`${base}/v1/database/${db}/call/${reducer}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await identity()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (r.status === 401) token = undefined;
  if (!r.ok) throw new Error((await r.text()).slice(0, 200) || `HTTP ${r.status}`);
}

async function replyOf(nonce: string): Promise<string | undefined> {
  const r = await fetch(`${base}/v1/database/${db}/sql`, { method: 'POST', body: `select reply from musing where nonce = '${nonce}'` });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const [result] = (await r.json()) as { rows: unknown[][] }[];
  const row = result?.rows?.[0];
  return row && typeof row[0] === 'string' && row[0] ? row[0] : undefined;
}

/**
 * Ask a real mind about a question the world's rules wrote. Resolves with the reply (or `{ error }`),
 * after at most `patience` ms.
 */
export async function askMind(question: Question, want: Want, patience = 45_000): Promise<MindReply> {
  if (!base) return { error: 'this build has no live database to reach the minds through' };
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const began = performance.now();
  try {
    await call('muse', [nonce, JSON.stringify(question), want]);
  } catch (e) {
    return { error: `the question was not taken: ${String((e as Error).message ?? e)}` };
  }
  while (performance.now() - began < patience) {
    await new Promise((r) => setTimeout(r, 700));
    try {
      const text = await replyOf(nonce);
      if (text) {
        const reply = JSON.parse(text) as MindReply;
        reply.ms ??= Math.round(performance.now() - began);
        return reply;
      }
    } catch { /* a missed poll: try again */ }
  }
  return { error: `no answer within ${Math.round(patience / 1000)} s (is the thinker running?)` };
}
