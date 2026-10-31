import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
test('runtime overlay retains builtin reference capability without bundling it',()=>{
 const m=JSON.parse(read('manifest.json'));
 assert.ok(m.runtime.dependsOn.includes('builtin/auto-mention-resolver'));
 assert.equal(m.runtime.overrides['storyboard-writer'],'drama-storyboard-shot');
 assert.equal(m.runtime.overrides['screenplay-writer'],'drama-screenplay-writer');
 assert.ok(!m.skills.some(s=>s.name==='auto-mention-resolver'));
 for(const target of Object.values(m.runtime.overrides))assert.ok(m.skills.some(s=>s.name===target),target);
});
test('age variants are separately addressable resources with a real identity dependency',()=>{
 const text=read('skills/drama-character-prompt/SKILL.md');
 assert.ok(text.includes('年龄状态各用一个 H2'));
 assert.ok(!text.includes('不得把变体另开成二级标题'));
 assert.ok(text.includes('referenceSectionIds'));
 assert.ok(text.includes('同框'));
});
test('text-first stages do not require a paid image before storyboard',()=>{
 const text=read('skills/drama-pipeline/SKILL.md');
 assert.match(text,/\| 2 分镜文本/);
 assert.match(text,/\| 3 出图/);
 assert.ok(text.includes('重新加载 auto-mention-resolver'));
 assert.ok(text.includes('未授权媒体额度不阻塞文本'));
});
test('entity writers and image capabilities resolve to different skills',()=>{
 const m=JSON.parse(read('manifest.json'));
 for(const name of ['character','scene','prop']){
  assert.equal(m.runtime.overrides[name+'-writer'],'drama-'+name+'-writer');
  assert.equal(m.runtime.overrides[name+'-image'],'drama-'+name+'-prompt');
  assert.notEqual(m.runtime.overrides[name+'-writer'],m.runtime.overrides[name+'-image']);
 }
 assert.equal(m.skills.length,17);
});
test('scene skill prepares separately addressable views and preserves reference dependencies',()=>{
 const manifest=JSON.parse(read('manifest.json'));
 const text=read('skills/drama-scene-prompt/SKILL.md');
 const views=read('skills/drama-scene-prompt/references/scene-views.md');
 assert.equal(manifest.runtime.overrides['scene-image'],'drama-scene-prompt');
 for(const phrase of ['两个可生成 H2','场景基准图','多角度探索板','真实 mention','不能将基准与依赖它的图并发提交','不覆盖已有资源'])assert.ok(text.includes(phrase),phrase);
 for(const phrase of ['柜台长边朝向','可见和被遮挡','待核验','修表店','360°'])assert.ok(views.includes(phrase),phrase);
 assert.ok(!views.includes('每格必须出现全部'));
});
test('entity delivery and reference-purpose rules are shared across skill entry points',()=>{
 const contract=read('references/format-contract.md');
 for(const phrase of ['@ 是当前内容实际需要使用的参考或强依赖','剧本场次与分镜段可 @','同类不同实体','身份锚点 / 空间锚点 / 识别锚点','### 出图提示词','用户明确不需要提示词'])assert.ok(contract.includes(phrase),phrase);
 for(const name of ['drama-character-writer','drama-scene-writer','drama-prop-writer','drama-character-prompt','drama-scene-prompt','drama-prop-prompt','drama-entity-extract','drama-screenplay-writer','drama-storyboard-shot']){
  assert.ok(read('skills/'+name+'/SKILL.md').includes('../../references/format-contract.md'),name);
 }
 assert.ok(!read('skills/drama-script-doctor/SKILL.md').includes('每个场景首次出现的角色、场景和关键道具都应尝试补一次'));
});
test('series foundations are present in all relevant writing entry points',()=>{
 const shared=read('references/series-foundation.md');
 for(const n of ['drama-bootstrap','drama-pipeline','drama-screenplay-writer','drama-season-architect']){
  assert.ok(read('skills/'+n+'/SKILL.md').includes('../../references/series-foundation.md'),n);
 }
 for(const phrase of ['category: reference','立项书','全季计划','集数','第一集已存在','不擅改原稿']){
  assert.ok(shared.includes(phrase),phrase);
 }
 assert.ok(shared.includes('不扩展成全季立项'));
 assert.ok(shared.includes('不固定为 60 集'));
});
test('three interaction modes own the key-item card and paid-action reminders',()=>{
  const modes=read('references/interaction-modes.md');
  for(const mode of ['全自动','半自动','引导式'])assert.ok(modes.includes(mode),mode);
  // 半自动只由斜杠触发；关键项是四到六个选项 + 一个输入框。
  assert.match(modes,/半自动只由斜杠触发/);
  assert.match(modes,/四到六个选择项 \+ 一个输入框/);
  // 出图范围与分镜视频是卡片存在的理由，必须由用户先选。
  for(const phrase of ['三册出图','只出角色侧','不出图','是否做分镜视频'])assert.ok(modes.includes(phrase),phrase);
  assert.match(modes,/用户没选「三册出图」就等于不出图/);
  // 收费动作前提醒，但提醒不能替代确认。
  assert.match(modes,/提醒不是确认表单/);
  // 被 @ 的图必须先出：有依赖的项不得与前置同批提交。
  assert.match(modes,/不能同批提交/);
  // 三个入口把口径指回唯一事实源，不各写一套。
  for(const n of ['drama-pipeline','drama-bootstrap'])assert.ok(read('skills/'+n+'/SKILL.md').includes('../../references/interaction-modes.md'),n);
  assert.ok(read('references/format-contract.md').includes('interaction-modes.md'));
  assert.ok(read('skills/drama-character-prompt/SKILL.md').includes('interaction-modes.md'));
});
