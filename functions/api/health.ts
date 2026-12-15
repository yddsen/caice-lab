interface Env {
  LOTTERY_KV?: KVNamespace;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const cf = (
    context.request as Request & {
      cf?: { colo?: string; country?: string; asn?: number };
    }
  ).cf;

  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'caice-lab',
      runtime: 'cloudflare-pages-functions',
      colo: cf?.colo ?? 'LOCAL',
      country: cf?.country ?? 'LOCAL',
      hasKV: Boolean(context.env.LOTTERY_KV),
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    }
  );
};
