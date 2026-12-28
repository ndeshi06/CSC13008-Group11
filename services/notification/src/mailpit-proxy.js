import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

const COOKIE_NAME = 'cinema_mailpit_ui';
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function isReservedPath(url = '/') {
  const pathname = String(url).split('?')[0];
  return pathname === '/health'
    || pathname === '/internal'
    || pathname.startsWith('/internal/');
}

function safeEqual(left, right) {
  const a = createHash('sha256').update(String(left)).digest();
  const b = createHash('sha256').update(String(right)).digest();
  return timingSafeEqual(a, b);
}

function credentialsMatch(username, password, expectedUsername, expectedPassword) {
  if (!expectedUsername || !expectedPassword) return false;
  return safeEqual(username, expectedUsername) && safeEqual(password, expectedPassword);
}

function parseBasicAuth(header) {
  if (typeof header !== 'string') return null;
  const match = header.match(/^Basic\s+([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;

  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator < 0) return null;

  return {
    username: decoded.slice(0, separator),
    password: decoded.slice(separator + 1),
  };
}

function parseCookies(header) {
  if (typeof header !== 'string') return {};
  const cookies = {};

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name) continue;

    try {
      cookies[name] = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      // Ignore malformed cookie values.
    }
  }

  return cookies;
}

function sessionToken(username, password) {
  const key = createHash('sha256').update(`${username}\u0000${password}`).digest();
  return createHmac('sha256', key).update('cinema-mailpit-ui-session-v1').digest('base64url');
}

function writeRawResponse(socket, status, statusText, headers = {}) {
  const lines = [`HTTP/1.1 ${status} ${statusText}`];
  for (const [name, value] of Object.entries(headers)) {
    lines.push(`${name}: ${value}`);
  }
  lines.push('Content-Length: 0', 'Connection: close', '', '');
  socket.end(lines.join('\r\n'));
}

function authChallengeHeaders() {
  return {
    'WWW-Authenticate': 'Basic realm="Mailpit", charset="UTF-8"',
    'Cache-Control': 'no-store',
  };
}

export function createMailpitUi({
  upstreamUrl = 'http://127.0.0.1:8025',
  username = '',
  password = '',
  timeoutMs = 15_000,
} = {}) {
  const upstream = new URL(upstreamUrl);
  if (!['http:', 'https:'].includes(upstream.protocol)) {
    throw new Error('MAILPIT_UI_URL must use http or https.');
  }

  const transport = upstream.protocol === 'https:' ? https : http;
  const upstreamPort = upstream.port || (upstream.protocol === 'https:' ? 443 : 80);
  const upstreamOrigin = `${upstream.protocol}//${upstream.host}`;
  const expectedUsername = username.trim();
  const expectedPassword = password;
  const configured = Boolean(expectedUsername && expectedPassword);
  const token = configured ? sessionToken(expectedUsername, expectedPassword) : '';
  const basePath = upstream.pathname === '/' ? '' : upstream.pathname.replace(/\/$/, '');
  const upgradedSockets = new Set();

  function trackUpgradedSocket(socket) {
    upgradedSockets.add(socket);
    socket.once('close', () => upgradedSockets.delete(socket));
  }

  function authenticate(req) {
    if (!configured) return { authorized: false, viaBasic: false };

    const basic = parseBasicAuth(req.headers.authorization);
    if (basic && credentialsMatch(basic.username, basic.password, expectedUsername, expectedPassword)) {
      return { authorized: true, viaBasic: true };
    }

    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME] && safeEqual(cookies[COOKIE_NAME], token)) {
      return { authorized: true, viaBasic: false };
    }

    return { authorized: false, viaBasic: false };
  }

  function upstreamPath(url) {
    const suffix = String(url ?? '/').startsWith('/') ? String(url ?? '/') : `/${url}`;
    return `${basePath}${suffix}`;
  }

  function upstreamHeaders(req, { upgrade = false } = {}) {
    const headers = { ...req.headers };
    delete headers.host;
    delete headers.authorization;
    delete headers.cookie;
    delete headers['x-forwarded-for'];

    for (const name of HOP_BY_HOP_HEADERS) {
      if (upgrade && (name === 'connection' || name === 'upgrade')) continue;
      delete headers[name];
    }

    headers.host = upstream.host;
    if (headers.origin) headers.origin = upstreamOrigin;

    return headers;
  }

  function middleware(req, res, next) {
    if (isReservedPath(req.url)) return next();

    if (!configured) {
      return res.status(503).json({
        error: {
          code: 'MAILPIT_UI_NOT_CONFIGURED',
          message: 'Mailpit UI is not configured.',
        },
      });
    }

    const auth = authenticate(req);
    if (!auth.authorized) {
      res.set(authChallengeHeaders());
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Mailpit UI authentication is required.',
        },
      });
    }

    const headers = upstreamHeaders(req);
    const proxyReq = transport.request({
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstreamPort,
      method: req.method,
      path: upstreamPath(req.url),
      headers,
      timeout: timeoutMs,
    });

    proxyReq.on('response', (proxyRes) => {
      const responseHeaders = {};
      for (const [name, value] of Object.entries(proxyRes.headers)) {
        if (value === undefined || HOP_BY_HOP_HEADERS.has(name.toLowerCase())) continue;
        responseHeaders[name] = value;
      }

      responseHeaders['cache-control'] = 'no-store';
      responseHeaders['x-content-type-options'] = 'nosniff';
      responseHeaders['x-frame-options'] = 'DENY';
      responseHeaders['referrer-policy'] = 'no-referrer';

      if (auth.viaBasic) {
        const cookie = `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`;
        responseHeaders['set-cookie'] = responseHeaders['set-cookie']
          ? [...[responseHeaders['set-cookie']].flat(), cookie]
          : cookie;
      }

      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.statusMessage, responseHeaders);
      proxyRes.pipe(res);
    });

    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error('Mailpit upstream timed out.'));
    });

    proxyReq.on('error', () => {
      if (!res.headersSent) {
        res.set('Cache-Control', 'no-store');
        res.status(502).json({
          error: {
            code: 'MAILPIT_UI_UNAVAILABLE',
            message: 'Mailpit UI is unavailable.',
          },
        });
      } else {
        res.destroy();
      }
    });

    req.on('aborted', () => proxyReq.destroy());
    req.pipe(proxyReq);
  }

  function handleUpgrade(req, socket, head) {
    trackUpgradedSocket(socket);
    socket.on('error', () => {});

    if (isReservedPath(req.url)) {
      writeRawResponse(socket, 404, 'Not Found');
      return;
    }

    if (!configured) {
      writeRawResponse(socket, 503, 'Service Unavailable');
      return;
    }

    if (!authenticate(req).authorized) {
      writeRawResponse(socket, 401, 'Unauthorized', authChallengeHeaders());
      return;
    }

    const proxyReq = transport.request({
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstreamPort,
      method: req.method ?? 'GET',
      path: upstreamPath(req.url),
      headers: upstreamHeaders(req, { upgrade: true }),
      timeout: timeoutMs,
    });

    proxyReq.on('upgrade', (proxyRes, proxySocket, proxyHead) => {
      trackUpgradedSocket(proxySocket);
      let responseHead = `HTTP/1.1 ${proxyRes.statusCode} ${proxyRes.statusMessage}\r\n`;
      for (let index = 0; index < proxyRes.rawHeaders.length; index += 2) {
        responseHead += `${proxyRes.rawHeaders[index]}: ${proxyRes.rawHeaders[index + 1]}\r\n`;
      }
      responseHead += '\r\n';

      socket.write(responseHead);
      if (proxyHead?.length) socket.write(proxyHead);
      if (head?.length) proxySocket.write(head);

      proxySocket.pipe(socket);
      socket.pipe(proxySocket);

      const closeBoth = () => {
        socket.destroy();
        proxySocket.destroy();
      };
      socket.on('error', closeBoth);
      proxySocket.on('error', closeBoth);
      socket.on('close', () => proxySocket.destroy());
      proxySocket.on('close', () => socket.destroy());
    });

    proxyReq.on('response', (proxyRes) => {
      let responseHead = `HTTP/1.1 ${proxyRes.statusCode} ${proxyRes.statusMessage}\r\n`;
      for (let index = 0; index < proxyRes.rawHeaders.length; index += 2) {
        responseHead += `${proxyRes.rawHeaders[index]}: ${proxyRes.rawHeaders[index + 1]}\r\n`;
      }
      responseHead += 'Connection: close\r\n\r\n';
      socket.end(responseHead);
      proxyRes.resume();
    });

    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error('Mailpit upstream timed out.'));
    });

    proxyReq.on('error', () => {
      writeRawResponse(socket, 502, 'Bad Gateway');
    });

    proxyReq.end();
  }

  function closeConnections() {
    for (const socket of upgradedSockets) socket.destroy();
    upgradedSockets.clear();
  }

  return {
    middleware,
    handleUpgrade,
    closeConnections,
    isConfigured: configured,
  };
}

export function createMailpitUiFromEnv(env = process.env) {
  if (String(env.EMBEDDED_MAILPIT ?? '').toLowerCase() !== 'true') return null;

  const username = (env.MAILPIT_UI_USER ?? '').trim();
  const password = env.MAILPIT_UI_PASSWORD ?? '';
  const ui = createMailpitUi({
    upstreamUrl: env.MAILPIT_UI_URL ?? 'http://127.0.0.1:8025',
    username,
    password,
  });

  return {
    ...ui,
    configurationError: !username || password.length < 12
      ? 'EMBEDDED_MAILPIT requires MAILPIT_UI_USER and MAILPIT_UI_PASSWORD (at least 12 characters).'
      : null,
  };
}
