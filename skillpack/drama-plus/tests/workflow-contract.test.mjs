import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
test('runtime overlay retains builtin reference capability without bundling it',()=>{
 const m=JSON.parse(read('manifest.json'));
 assert.ok(m.runtime.dependsOn.includes('builtin/auto-mention-resolver'));
 assert.ok(m.runtime.dependsOn.includes('builtin/sop'));
 assert.ok(m.runtime.dependsOn.includes('builtin/creation-kernel'));
 assert.ok(read('skills/drama-pipeline/SKILL.md').includes('`sop`'));
 assert.equal(m.runtime.overrides['storyboard-writer'],'drama-storyboard-shot');
 assert.equal(m.runtime.overrides['screenplay-writer'],'drama-screenplay-writer');
 assert.ok(!m.skills.some(s=>s.name==='auto-mention-resolver'));
 for(const target of Object.values(m.runtime.overrides))assert.ok(m.skills.some(s=>s.name===target),target);
});
test('platform choice connects the card to the shared kernel and continuation',()=>{
 const modes=read('references/interaction-modes.md');
 const pipeline=read('skills/drama-pipeline/SKILL.md');
 const continuation=read('references/workflow-continuation.md');
 for(const option of ['红果','抖音','快手','allowCustom: true'])assert.ok(modes.includes(option),option);
 assert.ok(modes.includes('`creation-kernel`'));
 assert.ok(pipeline.includes('`creation-kernel`'));
 assert.ok(continuation.includes('`creation-kernel`'));
 assert.ok(!JSON.parse(read('manifest.json')).skills.some(s=>s.name==='creation-kernel'));
});
test('new projects default to landscape and selected text deliverables enter SOP',()=>{
 const format=read('references/format-contract.md');
 const modes=read('references/interaction-modes.md');
 const pipeline=read('skills/drama-pipeline/SKILL.md');
 assert.ok(format.includes('默认原生横屏 16:9、无黑边'));
 assert.ok(format.includes('结构不许丢'));
 assert.ok(modes.includes('文本交付范围'));
 assert.ok(pipeline.includes('剧本、角色设定文本、分镜文本分别列为交付物'));
});
test('scene and prop design keeps the subject clear without a fixed aspect ratio',()=>{
 const format=read('references/format-contract.md');
 for(const phrase of ['场景单图建议横屏','道具设计优先建议横版 16:9','不强制横竖比例','组合板须突出本次主体','核对多视图与场景中的物件是否一致'])assert.ok(format.includes(phrase),phrase);
 assert.ok(read('skills/drama-scene-prompt/SKILL.md').includes('场景可包含符合设定的道具'));
 assert.ok(read('skills/drama-prop-prompt/SKILL.md').includes('场景与道具组合板'));
 assert.ok(read('skills/drama-character-prompt/SKILL.md').includes('合成板固定**横版 16:9**'));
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
 for(const phrase of ['@ 是当前内容实际需要使用的参考或强依赖','剧本场次与分镜段可 @','同类不同实体','身份锚点 / 空间锚点 / 识别锚点','### 出图提示词','完整三册文本包含每个 H2 的出图提示词'])assert.ok(contract.includes(phrase),phrase);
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
  // 半自动只由斜杠触发；开放式问题不限定题材或答案。
  assert.match(modes,/半自动只由斜杠触发/);
  for(const phrase of ['allowCustom: true','用户原文','你来定','不预选推荐项','萌宠系列','先修正建议再展示','保留原方向、采用新方向还是有意融合'])assert.ok(modes.includes(phrase),phrase);
  for(const phrase of ['7 至 9 道选择题 + 一个补充输入框','3 至 5 个具体','主角与人物关系','故事设定与钩子','故事驱动与基调','等用户提交后再立项','自然语言新建立项也要先出开场卡片'])assert.ok(modes.includes(phrase),phrase);
  assert.ok(!modes.includes('都市复仇 / 都市逆袭'));
  // 出图范围与分镜视频是卡片存在的理由，必须由用户先选。
  for(const phrase of ['三册出图','只出角色侧','不出图','是否做分镜视频'])assert.ok(modes.includes(phrase),phrase);
  assert.match(modes,/选「只出角色侧」只允许角色出图/);
  assert.match(modes,/未选择出图范围时不得默认出图/);
  // 收费动作前提醒，但提醒不能替代确认。
  assert.match(modes,/提醒不是确认表单/);
  // 被 @ 的图必须先出：有依赖的项不得与前置同批提交。
  assert.match(modes,/不能同批提交/);
  // 三个入口把口径指回唯一事实源，不各写一套。
  for(const n of ['drama-pipeline','drama-bootstrap'])assert.ok(read('skills/'+n+'/SKILL.md').includes('../../references/interaction-modes.md'),n);
  assert.ok(read('references/format-contract.md').includes('interaction-modes.md'));
  assert.ok(read('skills/drama-character-prompt/SKILL.md').includes('interaction-modes.md'));
});
test('image batches follow purpose and dependencies without excluding scene and prop combinations',()=>{
 const modes=read('references/interaction-modes.md');
 for(const phrase of ['场景与道具可以结合','避免同时追加互相冲突的格式','参考依赖'])assert.ok(modes.includes(phrase),phrase);
 assert.ok(!modes.includes('不得把场景与道具'));
});
