#!/usr/bin/env node
/**
 * 构建短剧技能包：校验 → 收集 → 打 zip → 出 sha256。
 *
 * 零依赖：ZIP 自己写（deflate + CRC32），不依赖 zip 命令行或第三方包。
 * 构建是确定性的：固定时间戳、固定条目顺序，同一份源produces同一个 sha256。
 *
 * 用法：node scripts/build-skillpack.mjs [--out dist]
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

const IGNORED = new Set(['node_modules', '.git', 'dist', '.gates.jsonl', '.DS_Store', 'Thumbs.db']);
const REQUIRED_SKILL_FIELDS = ['name', 'title', 'description'];

/* ------------------------------------------------------------------ */
/* CRC32 / ZIP                                                         */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = -1;
  for (let i = 0; i < buffer.length; i += 1) c = (c >>> 8) ^ CRC_TABLE[(c ^ buffer[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

/** 固定 DOS 时间，保证构建可复现（1980-01-01 00:00）。 */
const DOS_TIME = 0;
const DOS_DATE = 33; // 1980-01-01

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const deflated = deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuffer, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuffer);

    offset += local.length + nameBuffer.length + body.length;
  }

  const centralBuffer = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([Buffer.concat(locals), centralBuffer, eocd]);
}

/* ------------------------------------------------------------------ */
/* 收集与校验                                                          */
/* ------------------------------------------------------------------ */

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (IGNORED.has(name)) continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, base, out);
    else out.push({ full, name: relative(base, full).split('\\').join('/') });
  }
  return out;
}

function parseFrontmatter(text) {
  text = text.replace(/\r\n?/g, String.fromCharCode(10));
  if (!text.startsWith('---')) return null;
  const end = text.indexOf('\n---', 3);
  if (end < 0) return null;
  const block = text.slice(3, end).trim();
  const fields = {};
  for (const line of block.split('\n')) {
    const match = /^([A-Za-z_][\w-]*):\s*(.*)$/u.exec(line);
    if (match) fields[match[1]] = match[2].replace(/^["']|["']$/g, '').trim();
  }
  return fields;
}

function validateSkills() {
  const skillsDir = join(ROOT, 'skills');
  const problems = [];
  const names = [];
  for (const entry of readdirSync(skillsDir).sort()) {
    const file = join(skillsDir, entry, 'SKILL.md');
    if (!existsSync(file)) {
      problems.push(`${entry}: 缺 SKILL.md`);
      continue;
    }
    const text = readFileSync(file, 'utf8');
    const fields = parseFrontmatter(text);
    if (!fields) {
      problems.push(`${entry}: frontmatter 缺失或格式不对`);
      continue;
    }
    for (const field of REQUIRED_SKILL_FIELDS) {
      if (!fields[field]) problems.push(`${entry}: 缺字段 ${field}`);
    }
    if (fields.name && fields.name !== entry) {
      problems.push(`${entry}: name「${fields.name}」与目录名不一致`);
    }
    const bodyLines = text.split('\n').length;
    if (bodyLines > 200) problems.push(`${entry}: 正文 ${bodyLines} 行，超过 200 行上限`);
    names.push(entry);
  }
  return { names, problems };
}

function validateManifest(names) {
  const problems = [];
  const manifestPath = join(ROOT, 'manifest.json');
  if (!existsSync(manifestPath)) return ['缺 manifest.json'];
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const listed = (manifest.skills ?? []).map((s) => s.name);
  for (const name of names) {
    if (!listed.includes(name)) problems.push(`manifest.json 未登记技能 ${name}`);
  }
  for (const name of listed) {
    if (!names.includes(name)) problems.push(`manifest.json 登记了不存在的技能 ${name}`);
  }
  // 门文件必须存在
  for (const skill of manifest.skills ?? []) {
    for (const gateFile of skill.gates ?? []) {
      if (!existsSync(join(ROOT, 'gates', gateFile))) {
        problems.push(`技能 ${skill.name} 引用的门文件不存在：gates/${gateFile}`);
      }
    }
  }
  return problems;
}

/* ------------------------------------------------------------------ */

const outIndex = process.argv.indexOf('--out');
const outDir = outIndex >= 0 ? resolve(process.argv[outIndex + 1]) : join(ROOT, 'dist');

const version = readFileSync(join(ROOT, 'VERSION'), 'utf8').trim();
const PACK_NAME = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8')).name;
const { names, problems } = validateSkills();
const manifestProblems = validateManifest(names);
const allProblems = [...problems, ...manifestProblems];

if (allProblems.length > 0) {
  console.error('构建前校验失败：');
  for (const problem of allProblems) console.error(`  ✗ ${problem}`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

// The current importer only appends skills/<name>/references/*.md.
// Derive those copies inside the archive; keep shared authoring sources unique.
const files = walk(ROOT);
const packed = new Map(files.map(file => [file.name, readFileSync(file.full)]));
for (const name of names) {
  const main = 'skills/' + name + '/SKILL.md';
  const body = packed.get(main).toString('utf8').replace(
    /\(\.\.\/\.\.\/references\/([a-zA-Z0-9._-]+\.md)\)/g,
    (_, filename) => {
      const shared = packed.get('references/' + filename);
      if (!shared) throw new Error('共享参考缺失：' + filename);
      const destination = 'skills/' + name + '/references/' + filename;
      const existing = packed.get(destination);
      if (existing && !existing.equals(shared)) throw new Error('禁止手写共享契约副本：' + destination);
      packed.set(destination, shared);
      return '(references/' + filename + ')';
    },
  );
  packed.set(main, Buffer.from(body, 'utf8'));
}
const entries = [...packed.entries()].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
  .map(([name,data]) => ({name: PACK_NAME + '/' + name, data}));
const zip = buildZip(entries);
const zipName = `${PACK_NAME}-${version}.zip`;
const zipPath = join(outDir, zipName);
writeFileSync(zipPath, zip);

const digest = createHash('sha256').update(zip).digest('hex');
writeFileSync(`${zipPath}.sha256`, `${digest}  ${zipName}\n`, 'utf8');

console.log(`✓ 校验通过：${names.length} 个技能`);
console.log(`✓ 打包 ${entries.length} 个文件`);
console.log(`✓ ${zipPath}`);
console.log(`  大小 ${(zip.length / 1024).toFixed(1)} KB`);
console.log(`  sha256 ${digest}`);
