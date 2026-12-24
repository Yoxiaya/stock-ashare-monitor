import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { shell } from 'electron';
import type { SavedGrant } from './credential-store';

const base = 'https://webapi.futunn.com';
const CALLBACK_PORT = 60355;
const AUTHORIZATION_TIMEOUT_MS = 180_000;
const REQUEST_TIMEOUT_MS = 15_000;
const redirect = 'http://localhost:' + CALLBACK_PORT + '/callback';

async function oauthRequest(
  path: string,
  body: URLSearchParams | Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const form = body instanceof URLSearchParams;
  const response = await fetch(base + '/oauth2/' + path, {
    method: 'POST',
    headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { error?: string };
    if (error.error === 'invalid_grant') throw new Error('富途授权已过期，请重新连接富途。');
    throw new Error('富途授权接口返回 HTTP ' + response.status + '。');
  }
  return response.json() as Promise<Record<string, unknown>>;
}

export interface Credentials extends SavedGrant {
  accessToken: string;
  expiresAt: number;
}

function readToken(clientId: string, data: Record<string, unknown>, refreshToken?: string): Credentials {
  if (
    typeof data.access_token !== 'string' ||
    !Number.isFinite(data.expires_in) ||
    Number(data.expires_in) <= 0
  ) {
    throw new Error('富途返回了无效的访问令牌。');
  }
  if (typeof data.scope === 'string' && !data.scope.split(/\s+/).includes('quote:read')) {
    throw new Error('请在富途授权页面授予 quote:read 行情读取权限。');
  }
  const refresh = typeof data.refresh_token === 'string' ? data.refresh_token : refreshToken;
  if (!refresh) throw new Error('富途没有返回续期令牌，请重新授权。');
  return {
    clientId,
    accessToken: data.access_token,
    refreshToken: refresh,
    expiresAt: Date.now() + Number(data.expires_in) * 1000,
  };
}

export async function refreshCredentials(previous: SavedGrant) {
  return readToken(
    previous.clientId,
    await oauthRequest(
      'token',
      new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: previous.clientId,
        refresh_token: previous.refreshToken,
      }),
    ),
    previous.refreshToken,
  );
}

export async function authorizeFutu(clientId: string | undefined, saveClient: (clientId: string) => void) {
  if (!clientId) {
    const client = await oauthRequest('register', {
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'A股盯盘',
    });
    if (typeof client.client_id !== 'string') throw new Error('富途未返回客户端编号。');
    clientId = client.client_id;
    saveClient(clientId);
  }
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const url = new URL(base + '/oauth2/authorize/confirm');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    state,
    scope: 'quote:read',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  }).toString();

  const code = await requestAuthorizationCode(url, state);
  return readToken(
    clientId,
    await oauthRequest(
      'token',
      new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        redirect_uri: redirect,
        code_verifier: verifier,
      }),
    ),
  );
}

async function requestAuthorizationCode(url: URL, state: string) {
  // 浏览器打开前就可能收到回调，统一在等待结果时报告错误。
  let finish!: (outcome: string | Error) => void;
  const result = new Promise<string | Error>(resolve => {
    finish = resolve;
  });
  const server = createServer((request, response) => {
    const callback = new URL(request.url ?? '/', redirect);
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (
      request.method !== 'GET' ||
      callback.pathname !== '/callback' ||
      callback.searchParams.get('state') !== state
    ) {
      response.writeHead(400).end('无效的授权回调。');
      return;
    }
    const code = callback.searchParams.get('code');
    if (!code) {
      response.writeHead(400).end('授权未完成，请返回随笺。');
      finish(new Error('富途授权未完成。'));
      return;
    }
    response.end('已收到富途授权，请返回随笺查看连接状态。');
    finish(code);
  });
  const timer = setTimeout(() => finish(new Error('富途授权超时，请重试。')), AUTHORIZATION_TIMEOUT_MS);
  try {
    const listening = once(server, 'listening');
    server.listen(CALLBACK_PORT, 'localhost');
    await listening.catch(() => {
      throw new Error('无法在本机监听端口 ' + CALLBACK_PORT + '，请检查端口占用后重试。');
    });
    await shell.openExternal(url.toString());
    const code = await result;
    if (code instanceof Error) throw code;
    return code;
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}
