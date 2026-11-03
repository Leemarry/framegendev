#!/usr/bin/env node
/**
 * drama-check —— 短剧文档自检（零依赖）
 *
 * 检查格式、连续性和引用证据；--production 用于新版分镜严格检查。
 * 只做离线文本校验，不自动拦截网页生成、不证明视频视觉合格。
 *
 * 用法：
 *   node bin/drama-check.mjs storyboard <分镜.md> [--new-work]
 *   node bin/drama-check.mjs entities <角色.md> <场景.md> <道具.md> [--text | --production --resources <索引.json>]
 *   node bin/drama-check.mjs script <剧本.md>
 *   node bin/drama-check.mjs outline <分集总表.md>
 *   加 --json 输出机器可读结果
 *
 * 退出码：0 通过（可有 warning）；1 有 error；2 用法错误。
 */

import { readFileSync } from 'node:fs';
import { checkContinuity } from './storyboard-continuity.mjs';

const contract = readFileSync(new URL('../references/format-contract.md', import.meta.url), 'utf8');
const ruleBlock = /<!-- drama-rules -->[\s\S]*?~~~json\s*([\s\S]*?)~~~/.exec(contract);
if (!ruleBlock) throw new Error('格式契约缺少 drama-rules 配置');
const RULES = JSON.parse(ruleBlock[1]);

function fail(message) {
  console.error(message);
  process.exit(2);
}

function readDoc(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return fail(`读不到文件：${path}`);
  }
}

/** 按二级标题切节，返回 [{ title, line, body }] */
function sections(markdown) {
  const lines = markdown.split(/\r?\n/);
  const result = [];
  let current = null;
  let inFence = false;
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (line.startsWith('```')) {
      inFence = !inFence;
      return;
    }
    if (inFence) {
      if (current) current.body.push(raw);
      return;
    }
    const match = /^##\s+(.+)$/.exec(line);
    if (match) {
      current = { title: match[1].trim(), line: index + 1, body: [] };
      result.push(current);
      return;
    }
    if (current) current.body.push(raw);
  });
  return result;
}

/** 取「字段：值」，一行一个 */
function field(body, name) {
  const pattern = new RegExp(`^\\s*${name}\\s*[：:]\\s*(.+)$`);
  for (const raw of body) {
    const match = pattern.exec(raw.trim());
    if (match) return match[1].trim();
  }
  return '';
}

function seconds(value) {
  const match = /^(\d+(?:\.\d+)?)\s*秒?$/.exec(String(value).trim());
  return match ? Number(match[1]) : NaN;
}

function push(list, severity, code, message, where) {
  list.push({ severity, code, message, where });
}

/* ------------------------------- storyboard ------------------------------ */

function checkStoryboard(path) {
  const issues = [];
  const doc = readDoc(path);
  const shots = sections(doc);
  const fields = ['景别', '视角', '运镜', '时长', '动作', '台词'];
  let total = 0;
  let shotTotal = 0;

  shots.forEach((shot, index) => {
    const where = `#${index + 1} ${shot.title}`;
    const titleMatch = /^段(\d{2,3})\s+(\d+(?:\.\d+)?)s(?:\s*｜\s*.+)?$/.exec(shot.title);
    if (!titleMatch) {
      push(issues, 'error', 'title', '标题应为「段NN NNs｜落点」', where);
    }

    if (titleMatch && Number(titleMatch[1]) !== index + 1) push(issues, 'error', 'segment-sequence', '段编号必须连续', where);
    for (const name of fields) {
      if (name === '动作') {
        if (!/^\s*动作\s*[：:]/m.test(shot.body.join('\n'))) {
          push(issues, 'error', 'field', '缺「动作：」', where);
        }
        continue;
      }
      if (!field(shot.body, name)) {
        push(issues, 'error', 'field', `缺「${name}：」`, where);
      }
    }

    const value = seconds(field(shot.body, '时长'));
    if (Number.isNaN(value)) {
      push(issues, 'error', 'duration', '「时长：」必须是数字加「秒」', where);
    } else {
      total += value;
      if (!Number.isInteger(value)) {
        push(issues, 'error', 'duration-integer', `视频生成段时长必须是整数秒，当前为 ${value} 秒；请改为 4–15 秒内的整数`, where);
      }
      if (titleMatch && Number(titleMatch[2]) !== value) {
        push(issues, 'error', 'duration-mismatch', `标题 ${titleMatch[2]}s 与正文 ${value} 秒不一致`, where);
      }
      const text = shot.body.join('\n');
      if (value < RULES.segment.min) {
        push(issues, 'error', 'segment-short', `单段 ${value} 秒低于下限 ${RULES.segment.min} 秒`, where);
      }
      if (value > RULES.segment.max) {
        push(issues, 'error', 'too-long', `${value} 秒超过硬上限 ${RULES.segment.max} 秒`, where);
      }
      if (options.newWork && Number.isInteger(value) && !RULES.segment.allowedNew.includes(value)) {
        push(issues, 'error', 'new-work-duration', `新稿段时长须为 ${RULES.segment.allowedNew.join('、')} 秒之一，当前为 ${value} 秒`, where);
      }
    }

    // 段内镜头：镜头N（起–止秒，景别 机位）内容
    const cuts = shot.body
      .map((raw) =>
        /镜头(\d+)\s*[（(]\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*秒\s*[，,]([^）)]*)[）)]/.exec(raw.trim()),
      )
      .filter(Boolean)
      .map((match) => ({
        no: Number(match[1]),
        start: Number(match[2]),
        end: Number(match[3]),
        note: match[4],
        raw: match[0],
      }));

    if (cuts.length === 0) {
      push(issues, 'error', 'cut-missing', '段内没有「镜头N（起–止秒，景别 机位）」，模型不知道这一段里有几个镜头', where);
    } else {
      if (cuts.length < RULES.shot.perSegment[0] || cuts.length > RULES.shot.perSegment[1]) {
        push(
          issues,
          'warning',
          'cut-count',
          `段内 ${cuts.length} 个镜头，建议 ${RULES.shot.perSegment[0]}–${RULES.shot.perSegment[1]} 个`,
          where,
        );
      }
      let cursor = 0;
      let quickCuts = 0;
      cuts.forEach((cut, cutIndex) => {
        const cutWhere = `${where} 镜头${cut.no}`;
        if (cut.no !== cutIndex + 1) push(issues, 'error', 'cut-sequence', '镜头编号必须连续', where);
        const length = Number((cut.end - cut.start).toFixed(2));
        const quick = /快切/.test(cut.note) || /快切/.test(cut.raw);
        if (Math.abs(cut.start - cursor) > 0.01) {
          push(issues, 'error', 'cut-gap', `镜头${cut.no} 从 ${cut.start}s 开始，上一镜结束在 ${cursor}s`, cutWhere);
        }
        cursor = cut.end;
        if (length <= 0) {
          push(issues, 'error', 'cut-length', `镜头${cut.no} 起止时间不成立`, cutWhere);
        } else if (quick) {
          quickCuts += 1;
          if (length < RULES.shot.quickCut[0] || length > RULES.shot.quickCut[1]) {
            push(
              issues,
              'warning',
              'quick-cut-length',
              `快切 ${length} 秒，建议 ${RULES.shot.quickCut[0]}–${RULES.shot.quickCut[1]} 秒`,
              cutWhere,
            );
          }
        } else if (cuts.length > 1 && (length < RULES.shot.min || length > RULES.shot.max)) {
          push(
            issues,
            'warning',
            'cut-duration',
            `镜头${cut.no} ${length} 秒，建议 ${RULES.shot.min}–${RULES.shot.max} 秒`,
            cutWhere,
          );
        }
        if (cutIndex < cuts.length - 1 && /然后|接着|随即/.test(cut.raw)) {
          push(issues, 'warning', 'cut-connector', '段内换镜用「切」，不要写「然后／接着」', cutWhere);
        }
      });
      if (quickCuts > 1) {
        push(issues, 'warning', 'quick-cut-many', `一段里有 ${quickCuts} 个快切，每段最多 1 个`, where);
      }
      if (!Number.isNaN(value) && Math.abs(cursor - value) > 0.01) {
        push(issues, 'error', 'cut-tail', `段内镜头合计到 ${cursor}s，与段时长 ${value}s 不一致`, where);
      }
      shotTotal += cuts.length;
    }

    if (!/mention:\/\//.test(shot.body.join('\n'))) {
      push(issues, 'warning', 'mention', '这一段没有 @；请核验是否确有需要使用的参考', where);
    }

    const view = field(shot.body, '视角');
    if (view) {
      const parts = view.split('｜').map((part) => part.trim()).filter(Boolean);
      if (parts.length < 4) {
        push(issues, 'warning', 'view-coarse', `视角只有 ${parts.length} 段，建议「机位 景别 角度｜焦距景深｜构图｜视线焦点」`, where);
      }
      const compositions = ['三分法', '中心构图', '对角线', '对称'].filter((name) => view.includes(name));
      if (compositions.length > 1) {
        push(issues, 'warning', 'composition-multi', `构图写了 ${compositions.join('、')}，一镜只许一个`, where);
      }
    }

    const move = field(shot.body, '运镜');
    if (move && /[+＋]|然后|随即|接着/.test(move)) {
      push(issues, 'warning', 'camera-multi', '运镜叠加了多个动作，一镜只许一个主运镜', where);
    }
    const line = field(shot.body, '台词');
    if (line && line !== '无台词' && line !== '见逐镜对白') {
      for (const piece of line.split('｜')) {
        const dialogue = piece.includes('：') ? piece.slice(piece.indexOf('：') + 1) : piece;
        const chars = [...dialogue.replace(/[\s，。！？…、,.!?]/g, '')].length;
        if (chars > RULES.line.shotSuggestedChars) {
          push(issues, 'warning', 'line-length', `单句 ${chars} 字，超过 ${RULES.line.shotSuggestedChars} 字`, where);
        }
      }
    }
  });

  if (shots.length === 0) push(issues, 'error', 'empty', '分镜没有任何视频段', path);
  issues.push(...checkContinuity(shots, options, RULES));
  return { file: path, count: shots.length, shots: shotTotal, total, issues };
}

/* -------------------------------- entities ------------------------------- */

function checkEntities(paths, options = {}) {
  if (paths.length !== 3) fail('entities 需要三个文件：角色.md 场景.md 道具.md');
  const [characterPath, scenePath, propPath] = paths;
  const issues = [];

  const data = options.resources?.data ?? options.resources;
  const resources = Array.isArray(data) ? data : data?.resources;
  if (options.resources && (!Array.isArray(resources) || resources.some(r => !r?.documentId || !r?.sectionId || !r?.title))) {
    push(issues, 'error', 'resource-format', '资源索引应为 resources 数组，每项须有 documentId/sectionId/title', '三册');
  }
  const resourceIndex = new Map((Array.isArray(resources) ? resources : []).map(r => [r.documentId + '/' + r.sectionId, r]));
  const entityField = (body, names) => {
    for (const raw of body) {
      const line = raw.trim().replace(/^[-*+]\s+/, '').replace(/\*\*/g, '');
      for (const name of names) {
        const match = new RegExp('^' + name + '\\s*[：:]\\s*(.+)$').exec(line);
        if (match) return match[1].trim();
      }
    }
    return '';
  };
  const textFields = {
    character: [
      ['身份', '角色身份'],
      ['完整外观', '外观描述', '外观'],
      ['身份锚点', '外形锚点'],
      ['剧情功能', '功能'],
    ],
    scene: [
      ['空间结构'],
      ['固定陈设', '固定家具'],
      ['光线', '主要光源'],
      ['声音', '环境声'],
      ['相邻关系', '连接关系'],
    ],
    prop: [
      ['形制', '外观'],
      ['材质', '材质与做工'],
      ['识别锚点', '外形锚点'],
      ['状态变化', '状态'],
      ['剧情功能', '功能'],
    ],
  };
  const hasImagePrompt = body => {
    const heading = /^(?:#{3,6}\s+|\*\*)?出图提示词(?:\*\*)?\s*[：:]?\s*(.*)$/;
    for (let i = 0; i < body.length; i++) {
      const match = heading.exec(body[i].trim());
      if (!match) continue;
      const lines = [match[1]];
      for (let j = i + 1; j < body.length && !/^#{1,6}\s+/.test(body[j].trim()); j++) lines.push(body[j]);
      const content = lines.join('\n').replace(/<!--[^]*?-->/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
      if (content && !/^(?:待补|待填写|暂无|无|同上|见上文|参考上文|按规范出图|<[^>]+>)\s*[。.]?$/.test(content)) return true;
    }
    return false;
  };

  const inspect = (path, label, anchorNames, minAnchors, category) => {
    const entries = sections(readDoc(path));
    if (entries.length === 0) {
      push(issues, 'error', 'empty', `${label}册没有任何二级标题`, path);
      return 0;
    }
    entries.forEach((entry) => {
      const where = `${path}#${entry.title}`;
      const anchorName = anchorNames[0];
      if (!entityField(entry.body, ['功能', '剧情功能'])) {
        push(issues, options.production ? 'warning' : 'error', 'function', options.production ? '未找到「功能」字段，请核验剧情用途是否已用其他方式写明' : '缺「功能：」或「剧情功能：」，说不出为什么必须有它', where);
      }
      const anchor = entityField(entry.body, anchorNames);
      if (!anchor) {
        push(issues, 'error', 'anchor', `缺「${anchorName}：」`, where);
      } else if (!options.production && anchor.split(/[、,，]/).filter(part => part.trim()).length < minAnchors) {
        const count = anchor.split(/[、,，]/).filter(part => part.trim()).length;
        push(issues, 'error', 'anchor-count', `${anchorName}只有 ${count} 条，至少 ${minAnchors} 条`, where);
      }
      if (options.text) {
        for (const names of textFields[category] ?? []) {
          if (!entityField(entry.body, names)) {
            push(issues, 'error', 'text-field', `文本三册缺少「${names[0]}」正文，不能只交提取骨架`, where);
          }
        }
        if (!hasImagePrompt(entry.body)) {
          push(issues, 'error', 'image-prompt', '完整文本三册缺少非空的「出图提示词」小节', where);
        }
      }
      if (!options.production) return;
      if (!hasImagePrompt(entry.body)) push(issues, 'error', 'image-prompt', '缺少非空的「出图提示词」小节', where);
      const text = entry.body.join('\n');
      for (const match of text.matchAll(/@\[((?:\\.|[^\]\\])+)\]\(\s*<?((?:mention|asset):\/\/[^\s)>]+)>?\)/g)) {
        let url, section, documentID;
        try {
          url = new URL(match[2]);
          section = decodeURIComponent(url.pathname.replace(/^\/+|\/+$/g, ''));
          documentID = decodeURIComponent(url.hostname);
        } catch { push(issues, 'error', 'mention-format', '引用链接无法解析：' + match[1], where); continue; }
        if (url.protocol === 'asset:') {
          push(issues, 'warning', 'mention-identity-unverified', '素材引用的实体归属及必要性需人工核验：' + match[1], where);
          continue;
        }
        const key = documentID + '/' + section;
        if (!Array.isArray(resources)) {
          push(issues, 'error', 'mention-unverified', '有 @ 引用但没有资源索引；请提供 --resources 核验：' + match[1], where);
          continue;
        }
        const target = resourceIndex.get(key);
        if (!target) { push(issues, 'error', 'mention-target', '引用目标不存在：' + match[1], where); continue; }
        const type = target.type ?? target.sourceCategory ?? target.category;
        if (type !== category) {
          push(issues, 'error', 'mention-category', `${label}册不能 @ ${type || '未知类型'}：${match[1]}`, where);
          continue;
        }
        const self = resources.filter(r => (r.type ?? r.sourceCategory ?? r.category) === category && r.title === entry.title);
        if (self.length === 1 && self[0].documentId === target.documentId && self[0].sectionId === target.sectionId) {
          push(issues, 'error', 'mention-self', '不能引用当前章节自身：' + match[1], where);
          continue;
        }
        push(issues, 'warning', 'mention-identity-unverified', '同类不等于同一实体；需人工核验基准归属及引用必要性：' + match[1], where);
      }
    });
    return entries.length;
  };

  const characters = inspect(characterPath, '角色', ['身份锚点', '外形锚点', '外观锚点'], RULES.characters.minAnchors, 'character');
  const scenes = inspect(scenePath, '场景', ['空间锚点'], RULES.scene.minAnchors, 'scene');
  const props = inspect(propPath, '道具', ['识别锚点', '外形锚点', '外观锚点'], RULES.characters.minAnchors, 'prop');

  if (!characters || !scenes || !props) {
    push(issues, 'error', 'category-count', `三类必须有产出：角色 ${characters} / 场景 ${scenes} / 道具 ${props}`, '三册');
  }

  sections(readDoc(propPath)).forEach((entry) => {
    if (!field(entry.body, '尺度')) {
      push(issues, 'warning', 'scale', '道具建议写「尺度：」作为画面参照', `${propPath}#${entry.title}`);
    }
  });

  return { file: `${characterPath}, ${scenePath}, ${propPath}`, count: characters + scenes + props, issues };
}

/* --------------------------------- script -------------------------------- */

function checkScript(path) {
  const issues = [];
  const scenes = sections(readDoc(path));
  if (!scenes.length) push(issues, 'error', 'empty', '剧本没有场次 H2', path);
  for (const scene of scenes) {
    const where = path + '#' + scene.title;
    for (const key of ['场景','出场','动作','台词']) {
      if (!scene.body.some(s => s.trim().startsWith(key + '：'))) push(issues, 'error', 'script-field', '缺字段：' + key, where);
    }
    let dialogue = false;
    for (const raw of scene.body) {
      let text = raw.trim();
      if (text.startsWith('台词：')) { dialogue = true; text = text.slice(3).trim(); }
      else if (/^(动作|场景|出场|道具|静场|时长|音乐)[：:]/.test(text)) dialogue = false;
      if (!dialogue || !text || text === '无台词') continue;
      for (const piece of text.split('｜')) {
        const match = /^[^：:]+[：:](.+)$/.exec(piece);
        if (!match) { push(issues,'error','script-dialogue','台词须带说话者',where); continue; }
        const chars = [...match[1].replace(/[\s，。！？…、,.!?“”「」]/g,'')].length;
        if (chars > RULES.line.scriptMaxChars) push(issues,'error','script-line-length','剧本单句 '+chars+' 字，超过 '+RULES.line.scriptMaxChars+' 字；保留原话标记待拆分',where);
      }
    }
  }
  return { file: path, count: scenes.length, issues };
}

/* -------------------------------- outline -------------------------------- */

function checkOutline(path) {
  const issues = [];
  const tableLines = readDoc(path)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && !/^\|[\s\-|:]+\|$/.test(line));

  if (tableLines.length < 2) {
    push(issues, 'error', 'empty', '分集总表没有数据行（需要表头 + 至少一集）', path);
    return { file: path, count: 0, issues };
  }

  const header = tableLines[0].split('|').slice(1, -1).map((cell) => cell.trim());
  const column = (name) => header.findIndex((cell) => cell.includes(name));
  const hookColumn = column('钩子');
  const beatColumn = column('爽点');
  const rows = tableLines.slice(1).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));

  const cap = Math.min(15, Math.max(5, 4 + Math.ceil(rows.length / 10)));
  let lastBeat = null;
  rows.forEach((cells, index) => {
    const episode = Number(cells[0]) || index + 1;
    const where = `${path} 第${episode}集`;

    if (hookColumn >= 0 && !cells[hookColumn]) {
      push(issues, 'warning', 'hook', '这一集没写钩子', where);
    }

    const beat = beatColumn >= 0 ? cells[beatColumn] : '';
    if (beat && beat !== '—' && beat !== '-') {
      if (lastBeat !== null && episode - lastBeat > RULES.outline.beatGap) {
        push(issues, 'error', 'beat-gap', `距上一个爽点 ${episode - lastBeat} 集，超过 ${RULES.outline.beatGap} 集`, where);
      }
      lastBeat = episode;
    }
  });

  const all = rows.flat().join(' ');
  const scenes = new Set((all.match(/场景[：:]\s*([^，,；;\s]+)/g) || []).map((item) => item.replace(/场景[：:]\s*/, '')));
  if (scenes.size > cap) {
    push(issues, 'warning', 'scene-cap', `场景 ${scenes.size} 个，上限 ${cap} 个（4+⌈集数/10⌉）`, path);
  }

  return { file: path, count: rows.length, issues };
}

/* ---------------------------------- main --------------------------------- */

const args = process.argv.slice(2);
const options = { production: false, text: false, newWork: false };
const files = [];
let json = false;
const target = args.shift();
for (let i=0; i<args.length; i++) {
  const arg=args[i];
  if (arg==='--json') json=true;
  else if (arg==='--production') options.production=true;
  else if (arg==='--new-work') options.newWork=true;
  else if (arg==='--text') options.text=true;
  else if (arg==='--resources' || arg==='--request') {
    const file=args[++i];
    if (!file || file.startsWith('--')) fail(arg+' 缺少 JSON 文件');
    try { options[arg.slice(2)] = JSON.parse(readDoc(file)); }
    catch { fail(arg+' 不是合法 JSON：'+file); }
  } else if (arg.startsWith('--')) fail('未知选项：'+arg);
  else files.push(arg);
}

if (!target || files.length === 0) {
  fail('用法：node bin/drama-check.mjs <storyboard|entities|script|outline> <文件...> [--json]');
}
if (options.newWork && target !== 'storyboard') fail('--new-work 只用于 storyboard');

let result;
switch (target) {
  case 'storyboard':
    result = checkStoryboard(files[0]);
    break;
  case 'entities':
    result = checkEntities(files, options);
    break;
  case 'script':
    result = checkScript(files[0]);
    break;
  case 'outline':
    result = checkOutline(files[0]);
    break;
  default:
    fail(`未知类型：${target}`);
}

const errors = result.issues.filter((issue) => issue.severity === 'error');
const warnings = result.issues.filter((issue) => issue.severity === 'warning');

if (json) {
  console.log(JSON.stringify({ ...result, errors: errors.length, warnings: warnings.length }, null, 2));
} else {
  for (const issue of result.issues) {
    const mark = issue.severity === 'error' ? '✗' : '!';
    console.log(`${mark} ${issue.where}  [${issue.code}] ${issue.message}`);
  }
  const head = `${result.file}：${result.count} 项，error ${errors.length}，warning ${warnings.length}`;
  console.log(errors.length === 0 ? `✓ ${head}` : `✗ ${head}`);
}

process.exit(errors.length === 0 ? 0 : 1);
