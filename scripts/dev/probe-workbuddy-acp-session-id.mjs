#!/usr/bin/env node
/**
 * 诊断：WorkBuddy 桌面 /api/v1/acp 的 session/new 是「新建独立会话」还是「绑定当前活跃会话」。
 *
 * 只做 initialize + 多次 session/new，不发 prompt，避免污染真实会话。
 * 判据：
 *   - 多次 session/new 返回的 sessionId 各不相同 → 真新建，可作后端；
 *   - 都返回同一个 id（且等于当前对话 id）→ 串到活跃会话，不可用。
 *
 * 用法：node scripts/dev/probe-workbuddy-acp-session-id.mjs --base http://127.0.0.1:57235
 */

const readArg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? fallback : value;
};

const BASE = readArg('base', 'http://127.0.0.1:57235');
const TIMEOUT_MS = Number(readArg('timeout', '40')) * 1000;

const startedAt = Date.now();
const pending = new Map();
const eventCounts = new Map();
let connId = null;
let sessionToken = null;

const log = (...args) => console.log(`[+${String(Date.now() - startedAt).padStart(5)}ms]`, ...args);

function dispatch(msg) {
  if (msg.method === 'session/update') {
    const name = msg.params?.update?.sessionUpdate ?? 'unknown';
    eventCounts.set(name, (eventCounts.get(name) ?? 0) + 1);
    return;
  }
  if (msg.method) {
    if (msg.id !== undefined) {
      post({ jsonrpc: '2.0', id: msg.id, result: { optionId: 'allow' } }).catch(() => {});
    }
    return;
  }
  if (msg.id !== undefined && pending.has(msg.id)) {
    const entry = pending.get(msg.id);
    pending.delete(msg.id);
    entry.resolve(msg);
  }
}

async function pump(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        for (const line of block.split('\n')) {
          if (!line.trim() || line.startsWith('event:') || line.startsWith(':')) continue;
          const data = line.startsWith('data:') ? line.slice(5).trim() : line.trim();
          if (!data || data === '[DONE]') continue;
          try {
            dispatch(JSON.parse(data));
          } catch {
            /* 非 JSON 忽略 */
          }
        }
      }
    }
  } catch {
    /* 关闭属正常 */
  }
}

async function post(payload) {
  const response = await fetch(`${BASE}/api/v1/acp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'acp-connection-id': connId,
      ...(sessionToken ? { 'acp-session-token': sessionToken } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`${payload.method} → ${response.status} ${(await response.text()).slice(0, 200)}`);
  if (response.body) pump(response.body);
  return response.status;
}

function request(id, method, params) {
  const promise = new Promise((resolve) => pending.set(id, { resolve }));
  post({ jsonrpc: '2.0', id, method, params }).catch((error) => {
    pending.delete(id);
    log(`POST 失败 ${method}:`, error.message);
  });
  return promise;
}

async function main() {
  const sse = await fetch(`${BASE}/api/v1/acp`, { headers: { accept: 'text/event-stream' } });
  connId = sse.headers.get('acp-connection-id');
  sessionToken = sse.headers.get('acp-session-token');
  log(`SSE ${sse.status} connection-id=${connId}`);
  if (sse.body) pump(sse.body);

  const init = await request(1, 'initialize', { protocolVersion: 1, clientCapabilities: { fs: true, terminal: true } });
  log(`initialize → agent=${init.result?.agentInfo?.name ?? '?'} version=${init.result?.agentInfo?.version ?? '?'}`);

  const cases = [
    { label: 'A 同 cwd', cwd: 'E:/AI/framegendev' },
    { label: 'B 同 cwd 再来一次', cwd: 'E:/AI/framegendev' },
    { label: 'C 换一个没开过的 cwd', cwd: 'C:/Users/Amireux/AppData/Local/Temp/acp-probe-workdir' },
  ];

  let index = 2;
  for (const item of cases) {
    const res = await request(index++, 'session/new', { cwd: item.cwd, mcpServers: [] });
    if (res.error) {
      log(`${item.label} → error ${JSON.stringify(res.error).slice(0, 200)}`);
      continue;
    }
    log(`${item.label} → sessionId=${res.result?.sessionId} configOptions=${res.result?.configOptions?.length ?? 0}`);
  }

  log('历史回放事件统计:', JSON.stringify(Object.fromEntries(eventCounts)));
}

const timer = setTimeout(() => {
  log(`超时 ${TIMEOUT_MS}ms`);
  process.exit(2);
}, TIMEOUT_MS);

main()
  .then(() => {
    clearTimeout(timer);
    process.exit(0);
  })
  .catch((error) => {
    clearTimeout(timer);
    console.error(`[fail] ${error.message}`);
    process.exit(3);
  });
