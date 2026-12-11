export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response('Not Found', { status: 404 });
    }
    if (!env.APP) {
      return new Response('Service binding APP is not configured.', { status: 500 });
    }
    return env.APP.fetch(request);
  },
};
