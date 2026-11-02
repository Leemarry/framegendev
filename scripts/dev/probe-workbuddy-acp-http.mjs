#!/usr/bin/env node
/**
 * 探针：直接挂到「已经在跑的 WorkBuddy 桌面」上，走 ACP over HTTP SSE。
 *
 * 与 probe-codebuddy-acp.mjs 的区别：那个是 spawn 一个独立 CLI（需要自己的登录态），
 * 这个连的是桌面本体上那个已鉴权的 sidecar——不需要登录、不需要 key。
 *
 * 重要坑（2026-11-01 实测）：对同一个 cwd，连接建立后的**第一次** `session/new`
 * 会附着到该工作区当前活跃的会话（会整段回放历史，并且在会话忙时永远等不到回复）。
 * 因此本脚本在 session/new 之后检测「是否收到 user_message_chunk 回放」，
 * 命中就丢弃该会话、再开一个真正的空会话。
 *
 * 用法：
 *   node scripts/dev/probe-workbuddy-acp-http.mjs                        # 自动找端口
 *   node scripts/dev/probe-workbuddy-acp-http.mjs --base http://127.0.0.1:57235
 *   node scripts/dev/probe-workbuddy-acp-http.mjs --prompt "你好"
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const readArg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? fallback : value;
};

const PROMPT = readArg('prompt', '只回复四个字：链路已通');
const CWD = readArg('cwd', 'C:/Users/Amireux/AppData/Local/Temp/acp-probe-workdir');
const TIMEOUT_MS = Number(readArg('timeout', '90')) * 1000;

const startedAt = Date.now();
const pending = new Map();
const eventCounts = new Map();
let assistantText = '';
let sessionId = null;
let connId = null;
let sessionToken = null;
let BASE = readArg('base', null);

const log = (...args) => console.log(`[+${String(Date.now() - startedAt).padStart(5)}ms]`, ...args);
const count = (name) => eventCounts.get(name) ?? 0;

/** 从 WorkBuddy 进程的监听端口里找出 ACP 端点 */
async function discoverBase() {
  if (BASE) return BASE;
  let ports = [];
  try {
    const raw = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        "$pids=(Get-Process WorkBuddy -ErrorAction SilentlyContinue).Id; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ? { $pids -contains $_.OwningProcess } | % { $_.LocalPort } | Sort-Object -Unique",
      ],
      { encoding: 'utf8' },
    );
    ports = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^\d+$/.test(line));
  } catch (error) {
    log('端口枚举失败:', error.message);
  }
  for (const port of ports) {
    const base = `http://127.0.0.1:${port}`;
    try {
      const response = await fetch(`${base}/api/v1/acp`, {
        headers: { accept: 'text/event-stream' },
        signal: AbortSignal.timeout(2500),
      });
      const hasAcp = response.ok && response.headers.get('acp-connection-id');
      response.body?.cancel();
      if (hasAcp) {
        log(`自动发现 ACP 端点 ${base}（候选端口 ${ports.join(',')}）`);
        return base;
      }
    } catch {
      /* 换下一个 */
    }
  }
  throw new Error(`没找到 ACP 端点，候选端口 ${ports.join(',') || '(空)'}`);
}

function dispatch(msg) {
  if (msg.method === 'session/update') {
    const update = msg.params?.update;
    const name = update?.sessionUpdate ?? 'unknown';
    eventCounts.set(name, count(name) + 1);
    if (name === 'agent_message_chunk' && update.content?.type === 'text') {
      assistantText += update.content.text ?? '';
      process.stdout.write(update.content.text ?? '');
    } else if (name === 'tool_call' && update.title) {
      log(`tool: ${String(update.title).slice(0, 60)}`);
    }
    return;
  }
  if (msg.method) {
    log('agent→client:', msg.method);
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

/** 按 SSE 事件块或裸 JSON 行解析一条流；不 await 到底，交给调用方保持后台读 */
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
            log('raw:', data.slice(0, 160));
          }
        }
      }
    }
  } catch {
    /* 连接关闭属正常 */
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
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`POST ${payload.method ?? payload.id} → ${response.status} ${text.slice(0, 300)}`);
  }
  // 关键：POST 的响应可能是一条一直开着的 SSE，await body 会让整条请求永不返回。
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 建一个真正的空会话：跳过「附着到活跃会话」的那一次 */
async function freshSession(idSeed) {
  let id = idSeed;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const before = count('user_message_chunk');
    const res = await request(id++, 'session/new', { cwd: CWD, mcpServers: [] });
    if (res.error) throw new Error(`session/new: ${JSON.stringify(res.error).slice(0, 300)}`);
    await sleep(1200);
    const replayed = count('user_message_chunk') - before;
    const candidate = res.result?.sessionId;
    if (replayed > 0) {
      log(`第 ${attempt} 次 session/new 附着到活跃会话 ${candidate}（回放 ${replayed} 条用户消息），丢弃`);
      assistantText = '';
      continue;
    }
    log(`session/new 就绪 id=${candidate} configOptions=${res.result?.configOptions?.length ?? 0}`);
    return { id: candidate, nextSeed: id };
  }
  throw new Error('连续 3 次都附着到活跃会话，放弃');
}

async function main() {
  BASE = await discoverBase();
  mkdirSync(CWD, { recursive: true });
  log(`base=${BASE} cwd=${CWD}`);

  const sse = await fetch(`${BASE}/api/v1/acp`, { headers: { accept: 'text/event-stream' } });
  connId = sse.headers.get('acp-connection-id');
  sessionToken = sse.headers.get('acp-session-token');
  log(`SSE ${sse.status} connection-id=${connId} token=${sessionToken ? `${sessionToken.slice(0, 8)}…` : '(none)'}`);
  if (!sse.ok || !connId) throw new Error(`无法建立 ACP 连接：${sse.status}`);
  if (sse.body) pump(sse.body);

  const init = await request(1, 'initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: true },
  });
  if (init.error) throw new Error(`initialize: ${JSON.stringify(init.error)}`);
  log(
    `initialize ok protocolVersion=${init.result?.protocolVersion} agent=${init.result?.agentInfo?.name ?? '(未返回 agentInfo)'} keys=${Object.keys(init.result ?? {}).join(',')}`,
  );

  const { id, nextSeed } = await freshSession(2);
  sessionId = id;

  log(`prompt: ${JSON.stringify(PROMPT)}`);
  const startedPrompt = Date.now();
  const answer = await request(nextSeed, 'session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text: PROMPT }],
  });
  if (answer.error) throw new Error(`session/prompt: ${JSON.stringify(answer.error)}`);

  console.log('');
  log(`停因=${answer.result?.stopReason}`);
  log(`用量=${JSON.stringify(answer.result?.usage ?? null)}`);
  log(`回复=${JSON.stringify(assistantText)}`);
  log(`提示耗时=${Date.now() - startedPrompt}ms 总耗时=${Date.now() - startedAt}ms`);
  log(`事件统计=${JSON.stringify(Object.fromEntries(eventCounts))}`);
  process.exit(answer.result?.stopReason === 'end_turn' ? 0 : 4);
}

const timer = setTimeout(() => {
  log(`超时 ${TIMEOUT_MS}ms，sessionId=${sessionId}`);
  process.exit(2);
}, TIMEOUT_MS);

main()
  .then(() => clearTimeout(timer))
  .catch((error) => {
    clearTimeout(timer);
    console.error(`[fail] ${error.message}`);
    process.exit(3);
  });
