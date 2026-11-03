// Text contract checks; visual fidelity still requires inspecting generated frames.
export function checkContinuity(segments, options, rules) {
  const issues=[];
  const add=(code,message,where,severity='error')=>issues.push({severity,code,message,where});
  const field=(lines,key)=>lines.map(s=>s.trim()).find(s=>s.startsWith(key+'：'))?.slice(key.length+1).trim()??'';
  const names=s=>s==='无'?[]:s.split(/[、,，]/).map(s=>s.trim()).filter(Boolean);
  const pairs=s=>s==='无'?[]:s.split(/[；;]/).filter(Boolean).map(s=>{
    const i=s.indexOf('='); return i<0?['',s.trim()]:[s.slice(0,i).trim(),s.slice(i+1).trim()];
  });
  const data=options.resources?.data??options.resources;
  const resources=Array.isArray(data)?data:data?.resources;
  if(options.resources&&(!Array.isArray(resources)||resources.some(r=>!r||!r.documentId||!r.sectionId||!r.title))){
    add('resource-format','资源索引应为 resources 数组，每项须有 documentId/sectionId/title','整篇');
    return issues;
  }
  if(options.production&&!Array.isArray(resources)) add('mention-unverified','没有资源索引，无法证明 @ 目标；使用 --resources','整篇');
  if(options.production&&!options.request) add('request-unverified','本次仅检查文本与所给索引；实际路由参数/图片绑定仍须提交前核验','整篇','warning');
  const index=new Map((resources??[]).map(r=>[r.documentId+'/'+r.sectionId,r]));
  let previous;
  for(const segment of segments){
    const where=segment.title, body=segment.body, text=body.join(String.fromCharCode(10));
    const controlled=Boolean(field(body,'在场角色'));
    if(options.production||controlled) for(const key of ['场景','空间锚点','在场角色','画外声音','空间起点','道具起点','衔接','空间终点','道具终点','画幅','光线','参考用途']) {
      if(!field(body,key)) add('continuity-field','缺连续性字段：'+key,where);
    }
    if(!controlled&&!options.production) add('continuity-unverified','旧稿缺逐镜人数/机位/首尾状态，尚不可据此宣称可生产',where,'warning');
    const cast=names(field(body,'在场角色')), voice=names(field(body,'画外声音')), scene=field(body,'场景');
    const start=pairs(field(body,'空间起点')), end=pairs(field(body,'空间终点'));
    const propsIn=pairs(field(body,'道具起点')), propsOut=pairs(field(body,'道具终点'));
    if(controlled){
      if(new Set(cast).size!==cast.length) add('cast-duplicate','在场名单重复身份',where);
      for(const [label,entries] of [['空间起点',start],['空间终点',end],['道具起点',propsIn],['道具终点',propsOut]]) {
        if(entries.some(([k,v])=>!k||!v)) add('state-format',label+'使用 名称=状态，以分号分隔',where);
        if(new Set(entries.map(([k])=>k)).size!==entries.length) add('state-duplicate',label+'重复登记实体',where);
      }
      for(const n of cast) if(!start.some(([k])=>k===n)||!end.some(([k])=>k===n)) add('state-coverage','起终点遗漏 '+n,where);
    }
    const mentions=[...text.matchAll(/@\[([^\]]+)\]\(mention:\/\/([^/\s)]+)\/([^/\s)]+)\)/g)];
    const mentioned=new Map();
    for(const m of mentions){
      const r=index.get(m[2]+'/'+m[3]); mentioned.set(m[1],r);
      if(Array.isArray(resources)&&!r) add('mention-target','不存在的引用目标：'+m[1]+' '+m[2]+'/'+m[3],where);
      if(r&&r.title!==m[1]) add('mention-name','引用名与资源标题不一致：'+m[1]+' / '+r.title,where);
    }
    const needed=[...cast.map(n=>[n,'character']),...voice.filter(n=>n!=='旁白').map(n=>[n,'character'])];
    if(scene) needed.push([scene,'scene']);
    for(const [n,category] of needed){
      if(!mentioned.has(n)) add('mention-coverage','请核验本段是否确需该实体作为参考：'+n,where,'warning');
      const r=mentioned.get(n);
      if(r&&(r.type??r.sourceCategory)!==category) add('mention-category',n+'应绑定 '+category,where);
    }
    for(const n of new Set([...propsIn,...propsOut].map(([n])=>n))) if((resources??[]).some(r=>r.title===n&&(r.type??r.sourceCategory)==='prop')&&!mentioned.has(n)) add('mention-coverage','请核验本段是否确需该道具作为参考：'+n,where,'warning');
    const cuts=[];
    for(const line of body){
      const m=/^镜头(\d+)\s*[（(](\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)秒[，,]([^）)]*)[）)](.*)$/.exec(line.trim());
      if(m) cuts.push({no:Number(m[1]),start:Number(m[2]),end:Number(m[3]),body:[]});
      else if(cuts.length) cuts.at(-1).body.push(line);
    }
    let axis=previous?.scene===scene?previous.axis:undefined;
    for(const cut of cuts){
      const at=where+' 镜头'+cut.no;
      if(!controlled&&!options.production) continue;
      const m=/^(\d+)人(?:[；;](.*))?$/.exec(field(cut.body,'画内'));
      const entries=pairs(m?.[2]??'无'), ids=entries.map(([n])=>n), offscreen=names(field(cut.body,'画外'));
      cut.visible=ids;
      if(!m||Number(m[1])!==new Set(ids).size) add('cast-count','画内人数应等于独立身份数，包含肩背',at);
      if(new Set(ids).size!==ids.length) add('cast-duplicate','同一身份在本镜重复出现：'+ids.join('、'),at);
      if(entries.some(([n,v])=>!n||!v)) add('cast-format','画内使用 人数；姓名=画面位置/可见部分',at);
      if(!field(cut.body,'画外')) add('cast-offscreen','缺画外名单，无人时写“无”',at);
      for(const n of ids){
        if(voice.includes(n)) add('voice-visible','仅画外声音者不得出镜：'+n,at);
        if(!cast.includes(n)) add('cast-unknown','画内角色未登记：'+n,at);
        if(offscreen.includes(n)) add('cast-overlap','同一人同时写在画内画外：'+n,at);
      }
      for(const n of offscreen) if(!cast.includes(n)) add('cast-unknown','画外参与者未登记：'+n,at);
      for(const n of cast) if(!ids.includes(n)&&!offscreen.includes(n)) add('cast-coverage','该镜遗漏角色位置：'+n,at);
      const camera=field(cut.body,'机位'), parts=camera.split('｜');
      const part=k=>parts.find(p=>p.trim().startsWith(k+'：'))?.trim().slice(k.length+1).trim()??'';
      const axisName=part('轴线'), side=part('轴侧'), subject=part('主体'), shoulder=part('过肩');
      if(!camera||!axisName||!side||!subject||!shoulder) add('camera-field','机位缺位置朝向/轴线/轴侧/主体/过肩；不用过肩写“无”',at);
      if(shoulder&&shoulder!=='无'){
        if(shoulder===subject) add('shoulder-subject','过肩人物与被拍主体不能是同一人',at);
        if(!ids.includes(shoulder)||!ids.includes(subject)) add('shoulder-visible','过肩人与主体均须在画内',at);
        const view=entries.find(([n])=>n===shoulder)?.[1]??'';
        if(!/肩|背/.test(view)||/正脸|正面全身/.test(view)) add('shoulder-view','前景过肩者只写肩背，不重复正脸全身',at);
      }
      if(axis&&axis.name===axisName&&axis.side!==side){
        const bridge=field(cut.body,'轴线重建');
        if(!bridge.includes('镜头'+cut.no)||!/(中性|绕行|建立空间)/.test(bridge)) add('axis-jump','同轴换侧未重建空间：'+axis.side+' → '+side,at);
        else add('axis-review','已登记换轴桥接，仍须人工核对实际镜头',at,'warning');
      }
      axis={name:axisName,side};
    }
    const line=field(body,'台词'), budgets=new Map(), charCounts=new Map();
    const pieces=line==='见逐镜对白' ? cuts.flatMap(c=>c.body.map(s=>s.trim()).filter(s=>s.startsWith('对白：')).map(s=>'镜头'+c.no+' '+s.slice(3).trim())) : (line&&line!=='无台词'?line.split('｜'):[]);
    if(line==='见逐镜对白'&&!pieces.length) add('dialogue-shot','标记逐镜对白但未找到对白行',where);
    for(const piece of pieces){
      const m=/^镜头(\d+)\s+([^：:]+)[：:](.+)$/.exec(piece.trim());
      if(!m){if(options.production) add('dialogue-shot','台词须写 镜头N 说话者：原话',where);continue;}
      const c=cuts.find(c=>c.no===Number(m[1]));
      if(!c){add('dialogue-shot','台词引用不存在的镜头'+m[1],where);continue;}
      const delivery=/[（(](画外音|画外声|画外|旁白|VO|OS|内心独白|低声自语|自语|低声|同期对白)[）)]$/.exec(m[2]);
      const mode=delivery?.[1]??'';
      const speaker=(delivery?m[2].slice(0,delivery.index):m[2]).trim();
      if(controlled&&![...cast,...voice,'旁白'].includes(speaker)) add('dialogue-speaker','说话人未登记：'+speaker,where);
      if(controlled&&['画外','画外声','OS'].includes(mode)&&c.visible?.includes(speaker)) add('dialogue-visibility','画外现场说话者却在该镜画内：'+speaker,where);
      if(controlled&&!['画外','画外声','OS','画外音','旁白','VO','内心独白'].includes(mode)&&speaker!=='旁白'&&!c.visible?.includes(speaker)) add('dialogue-visibility','同期说话者不在画内，需明确画外方式：'+speaker,where);
      const chars=[...m[3].replace(/[\s，。！？…、,.!?“”「」]/g,'')].length;
      budgets.set(c.no,(budgets.get(c.no)??0)+chars/rules.line.estimatedCharsPerSecond);
      charCounts.set(c.no,(charCounts.get(c.no)??0)+chars);
    }
    for(const [no,seconds] of budgets){
      const c=cuts.find(c=>c.no===no);
      if(options.newWork&&charCounts.get(no)>(c.end-c.start)*rules.line.newWorkMaxCharsPerSecond) add('new-work-dialogue-rate','镜头'+no+'台词 '+charCounts.get(no)+' 字，超过每秒 '+rules.line.newWorkMaxCharsPerSecond+' 字上限',where);
      const timing=field(c.body,'台词预算');
      if(!timing){
        if(seconds>c.end-c.start) add('dialogue-overflow','镜头'+no+'台词估算 '+seconds.toFixed(2)+' 秒，超过 '+(c.end-c.start)+' 秒',where);
        if(options.production) add('dialogue-timing-unverified','镜头'+no+'仅按字数初筛，尚未核验停顿/独占动作与实际音频',where,'warning');
        continue;
      }
      const match=/^(实测|估算)(\d+(?:\.\d+)?)秒｜停顿：(\d+(?:\.\d+)?)秒｜独占动作：(\d+(?:\.\d+)?)秒(?:｜依据：(.+))?$/.exec(timing);
      if(!match){add('dialogue-budget-format','镜头'+no+'台词预算格式应为 实测/估算N秒｜停顿：N秒｜独占动作：N秒；实测还须依据',where);continue;}
      const measured=match[1]==='实测';
      if(measured&&Number(match[2])<=0) add('dialogue-budget-duration','镜头'+no+'有对白时实测发声时长必须大于0',where);
      if(measured&&!match[5]?.trim()) add('dialogue-budget-evidence','镜头'+no+'实测发声时长须记录音频来源及区间；机器不证明已试听',where);
      const speech=measured?Number(match[2]):Math.max(Number(match[2]),seconds);
      const total=speech+Number(match[3])+Number(match[4]);
      if(total>c.end-c.start+1e-9) add('dialogue-budget-overflow','镜头'+no+'发声+停顿+独占动作需 '+total.toFixed(2)+' 秒，超过 '+(c.end-c.start)+' 秒',where);
    }
    const transition=field(body,'衔接');
    if(previous&&controlled&&scene===previous.scene&&!/^(换场|时间跳跃)/.test(transition)){
      for(const [before,after,code] of [[previous.end,start,'state-jump'],[previous.propsOut,propsIn,'prop-jump']]){
        const a=new Map(before),b=new Map(after);
        for(const key of new Set([...a.keys(),...b.keys()])) if(a.get(key)!==b.get(key)) add(code,'相邻段状态未接上：'+key+'：'+(a.get(key)??'未登记')+' → '+(b.get(key)??'未登记'),where);
      }
    }
    previous={scene,end,propsOut,axis};
  }
  if(options.request){
    const req=options.request.data??options.request;
    if(segments.length!==1) add('request-scope','--request 仅对照一个 H2，不能拿一套设置验证异长批次','请求');
    else {
      const seconds=Number(field(segments[0].body,'时长').replace(/秒$/,''));
      if(req.params?.durationEnabled===false) add('request-duration-disabled','已关闭时长，不能声称按提示词秒数生成','请求');
      if(!Number.isInteger(req.params?.duration)||req.params.duration!==seconds) add('request-duration','任务 params.duration 与段长不一致或缺失；其他协议按实时 schema 人工核对','请求');
    }
  }
  return issues;
}
