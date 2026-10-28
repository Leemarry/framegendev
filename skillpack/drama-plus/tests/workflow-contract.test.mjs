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
