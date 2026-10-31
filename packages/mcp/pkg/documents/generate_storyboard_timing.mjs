import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const contract = readFileSync(new URL('../../../../skillpack/drama-plus/references/format-contract.md', import.meta.url), 'utf8');
const match = /<!-- drama-rules -->[\s\S]*?~~~json\s*([\s\S]*?)~~~/.exec(contract);
if (!match) throw new Error('格式契约缺少 drama-rules 配置');
const { segment } = JSON.parse(match[1]);
if (!Number.isInteger(segment?.min) || !Number.isInteger(segment?.max) || segment.min >= segment.max) {
  throw new Error('格式契约中的视频段时长范围无效');
}
const output = `// Code generated from drama-plus/references/format-contract.md; DO NOT EDIT.\n\npackage documents\n\nconst (\n\t// PlusSegmentMinSeconds is the minimum Plus segment length.\n\tPlusSegmentMinSeconds = ${segment.min}\n\t// PlusSegmentMaxSeconds is the maximum Plus segment length.\n\tPlusSegmentMaxSeconds = ${segment.max}\n)\n`;
writeFileSync(fileURLToPath(new URL('./storyboard_timing_limits_generated.go', import.meta.url)), output);
