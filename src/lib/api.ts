import type { DrawsPayload, GameType } from '../types/lottery';

export async function fetchDraws(
  game: GameType,
  options: { limit?: number; refresh?: boolean } = {}
): Promise<DrawsPayload> {
  const limit = options.limit ?? 200;
  const refreshParam = options.refresh ? '&refresh=1' : '';

  // Try Cloudflare Pages Function endpoint first
  try {
    const res = await fetch(`/api/draws?game=${game}&limit=${limit}${refreshParam}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as DrawsPayload;
        if (Array.isArray(data.draws) && data.draws.length > 0) {
          return data;
        }
      }
    }
  } catch {
    // Fall back to bundled static snapshot (e.g. during plain Vite dev without Wrangler)
  }

  const snapRes = await fetch(`/data/${game}.json`);
  if (!snapRes.ok) {
    throw new Error(`无法加载 ${game.toUpperCase()} 开奖数据（HTTP ${snapRes.status}）`);
  }
  const snap = (await snapRes.json()) as DrawsPayload;
  return {
    ...snap,
    source: 'snapshot',
    draws: snap.draws.slice(0, limit),
    total: Math.min(snap.draws.length, limit),
  };
}
