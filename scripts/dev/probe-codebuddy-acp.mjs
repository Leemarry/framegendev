#!/usr/bin/env node
/**
 * CodeBuddy CLI 作为 ACP 后端的端到端探针。
 *
 * 目的：绕开产品服务端，直接以 ACP 客户端身份拉起 `codebuddy --serve --acp`，
 * 走完 initialize → session/new → session/prompt，打印回复与用量。
 * 产品接入是否可行，先用这个脚本量一遍，再改 Go 侧代码。
 *
 * 用法：
 *   node scripts/dev/probe-codebuddy-acp.mjs
 *   node scripts/dev/probe-codebuddy-acp.mjs --prompt "只回复四个字：接入成功"
 *   node scripts/dev/probe-codebuddy-acp.mjs --cli "D:/path/to/codebuddy" --cwd . --timeout 240
 *
 * 退出码：
 *   0  拿到 end_turn 回复
 *   2  超时（多半是未登录或 ACP stdio 未启动）
 *   3  子进程提前退出（stdout/stderr 已打印，用于判断是 bundle 还是登录问题）
 *   4  JSON-RPC 返回 error
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_CLI =
  'D:/Program Files/WorkBuddy/resources/app.asar.unpacked/cli/bin/codebuddy';

function readArg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? fallback : value;
}

const cliPath = readArg('cli', DEFAULT_CLI);
const prompt = readArg('prompt', '只回复四个字：接入成功');
const cwd = path.resolve(readArg('cwd', process.cwd()));
const timeoutMs = Number(readArg('timeout', '180')) * 1000;
// 0 表示交给系统分配，避免与桌面服务发生端口冲突。
const port = readArg('port', '0');
const standardCLI = process.argv.includes('--standard-cli');

if (!existsSync(cliPath)) {
  console.error(`[fatal] 找不到 CLI：${cliPath}`);
  process.exit(1);
}

const env = {
  ...process.env,
  // lite-wb 是 WorkBuddy 随包的唯一 bundle；父进程通常已设置，独立运行时补上。
  CODEBUDDY_FORCE_LITE_WB_BUNDLE: standardCLI ? undefined : '1',
  // 桌面端注入了 65 个 CODEBUDDY_* 变量，其中 DOCUMENT_IPC_ADDRESS 会把子进程
  // 拽回桌面 broker，必须剔除；这里只保留 lite 分流与 shell 检查开关。
  CODEBUDDY_SKIP_GIT_BASH_CHECK: '1',
  CODEBUDDY_DOCUMENT_IPC_ADDRESS: undefined,
  CODEBUDDY_CONVERSATION_REQUEST_ID: undefined,
  CODEBUDDY_CONVERSATION_MESSAGE_ID: undefined,
};

const argv = standardCLI
  ? [cliPath, '--acp']
  : [cliPath, '--serve', '--acp', '--acp-transport', 'stdio', '--port', port];

console.log(`[probe] cli=${cliPath}`);
console.log(`[probe] cwd=${cwd} port=${port} prompt=${JSON.stringify(prompt)}`);

const startedAt = Date.now();
const child = spawn(process.execPath, argv, {
  cwd,
  env,
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});

let stage = 'initialize';
let stdoutBuffer = '';
let stderrTail = [];
let assistantText = '';
let finalUsage = null;
let settled = false;
let sawJsonRpc = false;

function finish(code, reason) {
  if (settled) return;
  settled = true;
  console.log(`\n[result] ${reason}`);
  console.log(`[result] 回复=${JSON.stringify(assistantText)}`);
  if (finalUsage) console.log(`[result] 用量=${JSON.stringify(finalUsage)}`);
  console.log(`[result] 耗时=${Date.now() - startedAt}ms`);
  try { child.kill(); } catch { /* 已退出 */ }
  setTimeout(() => process.exit(code), 150);
}

function send(message) {
  child.stdin.write(`${JSON.stringify(message)}\n`);
}

function onNotification(msg) {
  if (msg.method === 'session/update') {
    const update = msg.params?.update;
    if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
      assistantText += update.content.text ?? '';
    } else if (update?.sessionUpdate) {
      console.log(`[update] ${update.sessionUpdate}`);
    }
    return;
  }
  // 探针不执行 agent 反向请求。
  if (msg.id !== undefined) {
    console.log(`[agent-request] ${msg.method}`);
    send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Probe does not support client requests' } });
  }
}

function onResponse(msg) {
  if (msg.error) {
    console.error(`[error] ${JSON.stringify(msg.error)}`);
    finish(4, `JSON-RPC error: ${msg.error.message ?? 'unknown'}`);
    return;
  }
  if (stage === 'initialize' && msg.id === 1) {
    console.log(`[initialize] protocolVersion=${msg.result?.protocolVersion} agent=${JSON.stringify(msg.result?.agentInfo?.name ?? '')}`);
    stage = 'session';
    send({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd, mcpServers: [] } });
    return;
  }
  if (stage === 'session' && msg.id === 2) {
    const sessionId = msg.result?.sessionId;
    console.log(`[session] id=${sessionId} configOptions=${msg.result?.configOptions?.length ?? 0}`);
    stage = 'prompt';
    send({
      jsonrpc: '2.0',
      id: 3,
      method: 'session/prompt',
      params: { sessionId, prompt: [{ type: 'text', text: prompt }] },
    });
    return;
  }
  if (stage === 'prompt' && msg.id === 3) {
    finalUsage = msg.result?.usage ?? null;
    console.log(`[prompt-result] ${JSON.stringify(msg.result)}`);
    finish(msg.result?.stopReason === 'end_turn' ? 0 : 4, `stopReason=${msg.result?.stopReason ?? 'unknown'}`);
  }
}

child.stdout.on('data', (chunk) => {
  stdoutBuffer += chunk.toString('utf8');
  let index;
  while ((index = stdoutBuffer.indexOf('\n')) >= 0) {
    const line = stdoutBuffer.slice(0, index).trim();
    stdoutBuffer = stdoutBuffer.slice(index + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      // The HTTP server banner contains a password; do not print it.
      continue;
    }
    sawJsonRpc = true;
    if (msg.method) onNotification(msg);
    else onResponse(msg);
  }
});

child.stderr.on('data', (chunk) => {
  const text = chunk.toString('utf8').trim();
  if (!text) return;
  stderrTail.push(text);
  if (stderrTail.length > 40) stderrTail.shift();
  console.log(`[stderr] ${text.slice(0, 400)}`);
});

child.on('error', (error) => finish(3, `spawn 失败：${error.message}`));

child.on('exit', (code, signal) => {
  if (settled) return;
  console.log(`[exit] code=${code} signal=${signal} 未收到 JSON-RPC=${!sawJsonRpc}`);
  if (!sawJsonRpc) {
    console.log('[hint] 只有文本没有 JSON-RPC，说明 ACP stdio 没起来：检查是否未登录、端口是否被占用、bundle 变体是否正确');
  }
  finish(3, `子进程提前退出（code=${code}）`);
});

send({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: 1,
    clientCapabilities: {
      fs: { readTextFile: true, writeTextFile: true },
      terminal: true,
    },
  },
});

setTimeout(() => finish(2, `超时 ${timeoutMs}ms，stage=${stage}`), timeoutMs);
