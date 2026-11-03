import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/drama-check.mjs', import.meta.url));
const resources = { resources: [
  { documentId: 'cast', sectionId: 'a', title: '甲', type: 'character' },
  { documentId: 'cast', sectionId: 'b', title: '乙', type: 'character' },
  { documentId: 'cast', sectionId: 'c', title: '丙', type: 'character' },
  { documentId: 'sets', sectionId: 'room', title: '客厅', type: 'scene' },
] };
const good = [
  '# 连续性测试', '## 段01 8s｜客厅·对话',
  '景别：中景', '视角：平视过肩', '运镜：固定', '时长：8秒',
  '场景：客厅', '空间锚点：门侧和窗侧按已确认的场景主图命名',
  '在场角色：甲、乙、丙', '画外声音：无',
  '空间起点：甲=桌门侧坐；乙=桌窗侧坐；丙=门边站',
  '道具起点：手机=丙右手', '衔接：起段', '动作：',
  '镜头1（0–4秒，中景 平视 过肩）甲停下手，乙抬眼看甲。',
  '画内：2人；甲=左前景肩背；乙=右中景正脸', '画外：丙',
  '机位：甲后方靠墙，朝乙，平视，固定｜轴线：甲乙对话线｜轴侧：靠墙侧｜主体：乙｜过肩：甲',
  '镜头2（4–8秒，近景 平视）切甲，甲看乙；位置均不变。',
  '画内：1人；甲=左中景正脸', '画外：乙、丙',
  '机位：乙后方靠墙，朝甲，平视，固定｜轴线：甲乙对话线｜轴侧：靠墙侧｜主体：甲｜过肩：无',
  '台词：镜头1 乙：你说。｜镜头2 甲：等一下。',
  '空间终点：甲=桌门侧坐；乙=桌窗侧坐；丙=门边站', '道具终点：手机=丙右手',
  '画幅：16:9', '光线：窗侧自然光',
  '参考用途：甲、乙、丙为身份参考；客厅为空间参考；均不是首尾帧。',
  '@[甲](mention://cast/a) @[乙](mention://cast/b) @[丙](mention://cast/c) @[客厅](mention://sets/room)', '',
].join('\n');

function check(markdown, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'drama-continuity-'));
  try {
    const file = join(dir, 'input.md');
    writeFileSync(file, markdown);
    const args = [cli, options.target ?? 'storyboard', file, '--json'];
    if (options.production !== false && !options.target) args.push('--production');
    if (options.newWork) args.push('--new-work');
    if (options.index !== false && !options.target) {
      const p = join(dir, 'resources.json');
      writeFileSync(p, JSON.stringify(options.index ?? resources)); args.push('--resources', p);
    }
    if (options.request) {
      const p = join(dir, 'request.json');
      writeFileSync(p, JSON.stringify(options.request)); args.push('--request', p);
    }
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.ok(result.stdout.trim(), result.stderr);
    return JSON.parse(result.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const has = (r, code) => r.issues.some(x => x.code === code && x.severity === 'error');

test('same-format detail examples preserve the old segment and pass continuity validation', () => {
  const doc = readFileSync(new URL('../skills/drama-storyboard-shot/references/continuity-example.md', import.meta.url), 'utf8');
  const original = doc.slice(doc.indexOf('# 连续性测试'), doc.indexOf('### 同格式细化对照')).trim();
  const candidates = [...doc.matchAll(/^> (镜头\d+（[^）]+）.*)$/gm)].map(match => match[1]);
  assert.equal(candidates.length, 2);
  let detailed = original;
  for (const line of candidates) {
    const prefix = line.slice(0, line.indexOf('）') + 1);
    const old = original.split('\n').find(value => value.startsWith(prefix));
    assert.ok(old, 'existing shot number, time and framing must match');
    detailed = detailed.replace(old, line);
  }
  const protectedLines = text => text.split('\n').filter(line => !line.startsWith('镜头'));
  assert.deepEqual(protectedLines(detailed), protectedLines(original));
  assert.equal(check(original).errors, 0);
  assert.equal(check(detailed).errors, 0);
});

test('low spoken self-talk keeps a visible speaker and is not narration', () => {
  assert.equal(check(good.replace('镜头1 乙：你说。','镜头1 乙（低声自语）：你说。')).errors,0);
});

test('offscreen physical dialogue cannot name a visible speaker', () => {
  assert.ok(has(check(good.replace('镜头1 乙：你说。','镜头1 乙（画外）：你说。')),'dialogue-visibility'));
});

test('an in-room offscreen reply is allowed without moving the character', () => {
  assert.equal(check(good.replace('镜头1 乙：你说。','镜头1 丙（画外）：你说。')).errors,0);
});

test('inner narration can belong to the visible character', () => {
  assert.equal(check(good.replace('镜头1 乙：你说。','镜头1 乙（内心独白）：你说。')).errors,0);
});

test('dialogue budget includes pauses and exclusive action time', () => {
  const text=good.replace('画外：丙','画外：丙\n台词预算：估算2.5秒｜停顿：1秒｜独占动作：1秒');
  assert.ok(has(check(text),'dialogue-budget-overflow'));
});

test('measured audio can override character-rate guess with traceable evidence', () => {
  const text=good.replace('你说。','这句已经录好需要以实际音频时长安排镜头而不能只看字数。').replace('画外：丙','画外：丙\n台词预算：实测3秒｜停顿：0.3秒｜独占动作：0.5秒｜依据：测试录音A，0–3秒');
  assert.equal(check(text).errors,0);
});

test('measured speech needs an audio evidence reference', () => {
  const text=good.replace('画外：丙','画外：丙\n台词预算：实测3秒｜停顿：0秒｜独占动作：0秒');
  assert.ok(has(check(text),'dialogue-budget-evidence'));
});

test('spoken dialogue cannot claim a zero-second measured recording', () => {
  const text=good.replace('画外：丙','画外：丙\n台词预算：实测0秒｜停顿：0秒｜独占动作：0秒｜依据：测试录音A');
  assert.ok(has(check(text),'dialogue-budget-duration'));
});
test('distinct shoulder and subject count as two identities', () => assert.equal(check(good).errors, 0));
test('rejects repeated identity inside a frame', () => assert.ok(has(check(good.replace('乙=右中景正脸', '甲=右中景正脸')), 'cast-duplicate')));
test('shoulder owner cannot be own frontal subject', () => assert.ok(has(check(good.replace('主体：乙｜过肩：甲', '主体：甲｜过肩：甲')), 'shoulder-subject')));
test('rejects number and roster disagreement', () => assert.ok(has(check(good.replace('画内：2人', '画内：3人')), 'cast-count')));
test('voice-only person cannot become visible', () => assert.ok(has(check(good.replace('画外声音：无', '画外声音：甲')), 'voice-visible')));
test('rejects unbridged axis crossing', () => assert.ok(has(check(good.replace('轴侧：靠墙侧｜主体：甲', '轴侧：窗侧｜主体：甲')), 'axis-jump')));
test('rejects next-segment teleport and prop transfer', () => {
  const next = good.replace('段01', '段02').replace('衔接：起段', '衔接：切镜').replace('空间起点：甲=桌门侧坐', '空间起点：甲=窗边站').replace('道具起点：手机=丙右手', '道具起点：手机=乙右手');
  const r = check(good + next); assert.ok(has(r, 'state-jump')); assert.ok(has(r, 'prop-jump'));
});
test('rejects fabricated mention target', () => assert.ok(has(check(good.replace('cast/b)', 'cast/missing)')), 'mention-target')));
test('missing index never counts as verified', () => assert.ok(has(check(good, {index:false}), 'mention-unverified')));
test('rejects wrong entity category', () => {
  const index = structuredClone(resources); index.resources[1].type = 'prop';
  assert.ok(has(check(good, {index}), 'mention-category'));
});
test('unreferenced cast is flagged for review without forcing an unnecessary reference', () => {
  const result=check(good.replace('@[乙](mention://cast/b)', ''));
  assert.ok(result.issues.some(x=>x.code==='mention-coverage'&&x.severity==='warning'));
  assert.ok(!has(result,'mention-coverage'));
});
test('rejects fractional total but permits fractional internal timing', () => {
  assert.ok(has(check(good.replaceAll('8s', '8.5s').replace('时长：8秒', '时长：8.5秒')), 'duration-integer'));
  assert.equal(check(good.replace('0–4秒', '0–3.5秒').replace('4–8秒', '3.5–8秒')).errors, 0);
});
test('new-work duration uses the allowed list without invalidating legacy six-second segments', () => {
  const legacy = good.replaceAll('8s', '6s').replace('时长：8秒', '时长：6秒').replace('4–8秒', '4–6秒');
  assert.ok(!has(check(legacy), 'new-work-duration'));
  assert.ok(has(check(legacy, {newWork:true}), 'new-work-duration'));
  for(const duration of [4,5,8,10,12]) {
    const draft=good.replaceAll('8s', duration+'s').replace('时长：8秒', '时长：'+duration+'秒');
    assert.ok(!has(check(draft, {newWork:true}), 'new-work-duration'), String(duration));
  }
});
test('new-work enforces three characters per second even with measured audio', () => {
  const text=good.replace('你说。','一二三四五六七八九十甲乙丙。').replace('画外：丙','画外：丙\n台词预算：实测3秒｜停顿：0秒｜独占动作：0秒｜依据：录音');
  assert.ok(!has(check(text), 'new-work-dialogue-rate'));
  assert.ok(has(check(text, {newWork:true}), 'new-work-dialogue-rate'));
  const boundary=text.replace('一二三四五六七八九十甲乙丙。','一二三四五六七八九十甲乙。');
  assert.ok(!has(check(boundary, {newWork:true}), 'new-work-dialogue-rate'));
});
test('single stable take needs no artificial cuts', () => {
  const start=good.indexOf('镜头2'); const end=good.indexOf('台词：');
  const input=(good.slice(0,start)+good.slice(end)).replace('0–4秒','0–8秒').replace('台词：镜头1 乙：你说。｜镜头2 甲：等一下。','台词：镜头1 乙：你说。');
  assert.equal(check(input).errors, 0);
});
test('dialogue must fit assigned shot', () => assert.ok(has(check(good.replace('你说。', '这一长句必须按正常语速说完不能为了通过检查强行压缩成不可听清的快速声音。')), 'dialogue-overflow')));
test('task duration must equal segment duration', () => assert.ok(has(check(good,{request:{params:{duration:7,durationEnabled:true}}}), 'request-duration')));
test('disabled duration does not read seconds from prompt', () => assert.ok(has(check(good,{request:{params:{duration:8,durationEnabled:false}}}), 'request-duration-disabled')));
test('multiline screenplay accepts 35 characters and rejects 36', () => {
  const base=['# 第1集','## 场景01｜内景｜客厅｜日','场景：客厅','出场：甲','动作：甲坐下。','台词：','甲：'].join('\n');
  assert.equal(check(base+'字'.repeat(35),{target:'script'}).errors,0);
  assert.ok(has(check(base+'字'.repeat(36),{target:'script'}),'script-line-length'));
});
test('invalid resource snapshot is a reported error, never a process crash', () => {
  assert.ok(has(check(good,{index:{resources:'invalid'}}),'resource-format'));
});
test('same-shot dialogue is checked cumulatively', () => {
  const input=good.replace('你说。','这里一共有十二个字等一下。').replace('镜头2 甲：等一下。','镜头1 甲：这里也有十二个字等一下。');
  assert.ok(has(check(input),'dialogue-overflow'));
});
test('declared neutral bridge is reviewable rather than an unbridged jump', () => {
  const input=good.replace('轴侧：靠墙侧｜主体：甲','轴侧：窗侧｜主体：甲').replace('台词：','轴线重建：镜头2先以正面中性镜头建立关系，再移动到窗侧。'+String.fromCharCode(10)+'台词：');
  assert.equal(check(input).errors,0);
});


test('per-shot dialogue is checked without duplicating the original line', () => {
  const input=good.replace('画外：丙','画外：丙\n对白：乙（同期对白）：你说。\n演法：先吸气，抬眼后说出原话。').replace('画外：乙、丙','画外：乙、丙\n对白：甲：等一下。\n演法：放低音量，句尾停住。').replace('台词：镜头1 乙：你说。｜镜头2 甲：等一下。','台词：见逐镜对白');
  assert.equal(check(input).errors,0);
  assert.ok(has(check(input.replace('你说。','这是一句特别长特别长需要超过本镜时间才能清楚读完的台词绝对不能直接当成四秒内已经完成。')),'dialogue-overflow'));
});
