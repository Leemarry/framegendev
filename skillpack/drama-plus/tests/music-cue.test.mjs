import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const CLI = fileURLToPath(new URL('bin/drama-check.mjs', root));

function checkScript(markdown) {
  const dir = mkdtempSync(join(tmpdir(), 'drama-music-'));
  const file = join(dir, 'ep.md');
  writeFileSync(file, markdown, 'utf8');
  try {
    const stdout = execFileSync(process.execPath, [CLI, 'script', file, '--json'], {encoding: 'utf8'});
    return {status: 0, report: JSON.parse(stdout)};
  } catch (error) {
    return {status: error.status ?? 1, report: JSON.parse(error.stdout)};
  }
}

const WITH_MUSIC = `# 第1集 剧本

## 场景01｜外景｜祭台｜黄昏

场景：城西试炼祭台
出场：陆执、裴砚

动作：陆执把左手按回台面，铜牌离开桌面。
台词：陆执：这单我不接。
音乐：
编制与类型：低音鼓单点 + 二胡长音，无旋律
情绪功能：压迫与倒计时，让观众觉得他没有退路
入点：陆执把左手按回台面时进
参考曲目由后期剪辑确认，此处不指定曲名也不指定版本。
`;

test('音乐提示只写剧本，分镜只保留禁止条款', () => {
  const screenplay = read('skills/drama-screenplay-writer/SKILL.md');
  assert.ok(screenplay.includes('references/music-cue.md'));
  assert.ok(screenplay.includes('音乐'));
  assert.ok(screenplay.includes('不写进分镜'));

  const storyboard = read('skills/drama-storyboard-shot/SKILL.md');
  assert.ok(storyboard.includes('音乐（BGM）不属于分镜'));
  assert.ok(storyboard.includes('后期按实际切点对轨'));

  const cue = read('references/music-cue.md');
  for (const phrase of ['不写秒', '可替换', '台词 > 现场环境声 > 音乐']) {
    assert.ok(cue.includes(phrase), phrase);
  }
});

test('剧本的“音乐”字段不会把后续行误判成台词', () => {
  const {status, report} = checkScript(WITH_MUSIC);
  assert.equal(status, 0, JSON.stringify(report.issues ?? report));
  assert.equal(report.errors, 0);
  assert.ok(!report.issues.some((issue) => issue.code === 'script-dialogue'));
  assert.ok(!report.issues.some((issue) => issue.code === 'script-line-length'));
});

test('opening narration remains valid in the existing screenplay dialogue field', () => {
  const script = WITH_MUSIC.replace('台词：陆执：这单我不接。', '台词：旁白：他拒绝签字，代价是全家被赶出城。');
  const {status, report} = checkScript(script);
  assert.equal(status, 0, JSON.stringify(report.issues ?? report));
  assert.equal(report.errors, 0);
});

test('超长台词仍然报错，音乐字段没有放宽台词检查', () => {
  const long = '这单我不接因为签下去死的人是我不是他你们谁都别想让我按这个手印我宁可现在就被带走';
  const {status, report} = checkScript(WITH_MUSIC.replace('台词：陆执：这单我不接。', `台词：陆执：${long}。`));
  assert.equal(status, 1);
  assert.ok(report.issues.some((issue) => issue.code === 'script-line-length'), JSON.stringify(report.issues));
});
