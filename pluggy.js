// Cliente Pluggy API v2 compartilhado (funciona tanto no navegador/APK quanto no Node.js).
const PLUGGY_BASE = 'https://api.pluggy.ai';

function envVar(name) {
  return typeof process !== 'undefined' && process.env ? process.env[name] || '' : '';
}

export function parsePluggyItems(raw = envVar('PLUGGY_ITEMS')) {
  const text = String(raw || '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    const parsed = JSON.parse(text);
    return parsed.filter((x) => x && x.id).map((x) => ({ name: x.name || x.id, id: String(x.id).trim() }));
  }
  return text
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const idx = entry.indexOf(':');
      if (idx > 0) return { name: entry.slice(0, idx).trim(), id: entry.slice(idx + 1).trim() };
      return { name: entry, id: entry };
    });
}

export function createPluggyClient({
  clientId = envVar('PLUGGY_CLIENT_ID'),
  clientSecret = envVar('PLUGGY_CLIENT_SECRET'),
  items = parsePluggyItems(),
  fetchImpl = globalThis.fetch,
} = {}) {
  let cachedKey = '';
  let cachedExpiresAt = 0;

  async function authenticate(force = false) {
    if (!clientId || !clientSecret) {
      throw new Error('Credenciais da Pluggy (Client ID e Client Secret) não configuradas.');
    }
    if (!force && cachedKey && Date.now() < cachedExpiresAt) {
      return cachedKey;
    }
    const res = await fetchImpl(`${PLUGGY_BASE}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Erro ao autenticar na Pluggy (${res.status}): ${body.slice(0, 200)}`);
    }
    const data = await res.json();
    cachedKey = data.apiKey;
    cachedExpiresAt = Date.now() + 90 * 60 * 1000;
    return cachedKey;
  }

  async function request(pathOrUrl, { method = 'GET', body } = {}, retryAuth = true) {
    const apiKey = await authenticate();
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${PLUGGY_BASE}${pathOrUrl}`;
    const headers = { 'X-API-KEY': apiKey };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retryAuth) {
      await authenticate(true);
      return request(pathOrUrl, { method, body }, false);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Pluggy ${method} ${url} retornou ${res.status}: ${text.slice(0, 200)}`);
    }
    return res.json();
  }

  return {
    isConfigured() {
      return Boolean(clientId && clientSecret && items.length > 0);
    },

    getConfiguredItems() {
      return items;
    },

    async getItem(itemId) {
      return request(`/items/${encodeURIComponent(itemId)}`);
    },

    async getAccounts(itemId) {
      const data = await request(`/accounts?itemId=${encodeURIComponent(itemId)}`);
      return data.results || [];
    },

    async getTransactions(accountId, { fromDate = '', maxPages = 20 } = {}) {
      const all = [];
      let nextUrl = `/v2/transactions?accountId=${encodeURIComponent(accountId)}`;
      let page = 0;

      while (nextUrl && page < maxPages) {
        page += 1;
        const data = await request(nextUrl);
        const batch = data.results || [];
        if (!batch.length) break;

        let oldestInBatch = '9999-99-99';
        for (const tx of batch) {
          const iso = String(tx.date || '').slice(0, 10);
          if (iso && iso < oldestInBatch) oldestInBatch = iso;
          if (!fromDate || iso >= fromDate) {
            all.push(tx);
          }
        }

        if (fromDate && oldestInBatch < fromDate) break;
        if (!data.next) break;
        if (String(data.next).startsWith('http') || String(data.next).startsWith('/')) {
          nextUrl = data.next;
        } else {
          nextUrl = `/v2/transactions?accountId=${encodeURIComponent(accountId)}&after=${encodeURIComponent(data.next)}`;
        }
      }

      return all;
    },
  };
}
