import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/drama-check.mjs', import.meta.url));
const character = '# 角色册\n## 林晓（成年）\n- 剧情功能：主角。\n- 身份锚点：左眉尾浅疤、齐肩黑发。\n### 出图提示词\n成年女性，齐肩黑发，左眉尾浅疤。\n';
const scene = '# 场景册\n## 修表店\n- 功能：对话空间。\n- 空间锚点：后墙柜、侧墙货架、柜台。\n### 出图提示词\n无人修表店，后墙柜和侧墙货架。\n';
const prop = '# 道具册\n## 铜铃（旧）\n- 功能：信物。\n- 识别锚点：铜质、缺口在右侧。\n### 出图提示词\n一只旧铜铃，右侧有缺口。\n';
const resources = { resources: [
  { documentId: 'cast', sectionId: 'adult', title: '林晓（成年）', type: 'character' },
  { documentId: 'cast', sectionId: 'high', title: '林晓（高中）', type: 'character' },
  { documentId: 'sets', sectionId: 'shop', title: '修表店', type: 'scene' },
  { documentId: 'props', sectionId: 'new', title: '铜铃（新）', type: 'prop' },
] };

function check(overrides = {}, index = resources) {
  const dir = mkdtempSync(join(tmpdir(), 'plus-entity-gate-'));
  try {
    const paths = ['character', 'scene', 'prop'].map((kind, i) => {
      const file = join(dir, `${kind}.md`);
      writeFileSync(file, overrides[kind] ?? [character, scene, prop][i]);
      return file;
    });
    const args = [cli, 'entities', ...paths, '--production', '--json'];
    if (index !== null) {
      const file = join(dir, 'resources.json');
      writeFileSync(file, JSON.stringify(index));
      args.push('--resources', file);
    }
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.ok(result.stdout.trim(), result.stderr);
    return { status: result.status, report: JSON.parse(result.stdout) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const has = (report, code, severity = 'error') => report.issues.some(issue => issue.code === code && issue.severity === severity);

test('production gate accepts independent H2 sections with anchors and complete prompts', () => {
  const { status, report } = check();
  assert.equal(status, 0, JSON.stringify(report.issues));
});

test('production gate rejects missing anchors and empty prompts', () => {
  const { report } = check({ character: character.replace('- 身份锚点：左眉尾浅疤、齐肩黑发。\n', '').replace('成年女性，齐肩黑发，左眉尾浅疤。', '待补') });
  assert.ok(has(report, 'anchor'));
  assert.ok(has(report, 'image-prompt'));
});

test('production gate rejects a prompt that only refers to earlier text', () => {
  const { report } = check({ prop: prop.replace('一只旧铜铃，右侧有缺口。', '见上文') });
  assert.ok(has(report, 'image-prompt'));
});

test('character may not reference a scene merely because the story mentions it', () => {
  const { report } = check({ character: character + '@[修表店](mention://sets/shop?kind=section&category=scene)\n' });
  assert.ok(has(report, 'mention-category'));
});

test('same-category reference remains subject to identity and purpose review', () => {
  const { status, report } = check({ character: character + '@[林晓（高中）](mention://cast/high?kind=section)\n', prop: prop + '@[铜铃（新）](mention://props/new)\n' });
  assert.equal(status, 0, JSON.stringify(report.issues));
  assert.ok(has(report, 'mention-identity-unverified', 'warning'));
});

test('unknown, missing-index and self references cannot pass production checks', () => {
  assert.ok(has(check({ character: character + '@[不存在](mention://cast/missing)\n' }).report, 'mention-target'));
  assert.ok(has(check({ character: character + '@[林晓（高中）](mention://cast/high)\n' }, null).report, 'mention-unverified'));
  assert.ok(has(check({ character: character + '@[林晓（成年）](mention://cast/adult)\n' }).report, 'mention-self'));
});
