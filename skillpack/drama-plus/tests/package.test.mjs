import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';

test('archive puts every linked shared contract inside importer-readable skill references', () => {
  const root=fileURLToPath(new URL('..',import.meta.url));
  const out=mkdtempSync(join(tmpdir(),'drama-pack-'));
  try {
    const build=spawnSync(process.execPath,[join(root,'scripts/build-skillpack.mjs'),'--out',out],{encoding:'utf8'});
    assert.equal(build.status,0,build.stdout+build.stderr);
    const version=readFileSync(join(root,'VERSION'),'utf8').trim();
    const bytes=readFileSync(join(out,'drama-plus-'+version+'.zip'));
    const entries=new Map();
    for(let pos=0;bytes.readUInt32LE(pos)===0x04034b50;){
      const method=bytes.readUInt16LE(pos+8), size=bytes.readUInt32LE(pos+18);
      const n=bytes.readUInt16LE(pos+26), extra=bytes.readUInt16LE(pos+28);
      const name=bytes.subarray(pos+30,pos+30+n).toString();
      const begin=pos+30+n+extra, compressed=bytes.subarray(begin,begin+size);
      entries.set(name,(method===8?inflateRawSync(compressed):compressed).toString());
      pos=begin+size;
    }
    const contract=readFileSync(join(root,'references/format-contract.md'),'utf8');
    const skills=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8')).skills;
    let checked=0;
    for(const {name} of skills){
      const source=readFileSync(join(root,'skills',name,'SKILL.md'),'utf8');
      if(!source.includes('../../references/format-contract.md')) continue;
      checked++;
      const base='drama-plus/skills/'+name+'/';
      assert.equal(entries.get(base+'references/format-contract.md'),contract,name+' contract would be skipped by current importer');
      assert.ok(entries.get(base+'SKILL.md').includes('(references/format-contract.md)'),name+' has unresolved shared link');
    }
    assert.ok(checked>=4);
  } finally {rmSync(out,{recursive:true,force:true});}
});
