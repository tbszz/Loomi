const ACTIVE_STATUSES = new Set(['verified', 'user_asserted']);
const SECTION_TYPES = {name:['identity'],contact:['contact'],education:['education'],skills:['skill','project','experience'],projects:['project','metric','achievement'],experience:['experience','metric','achievement'],awards:['achievement']};

// Grounding lets a resume speak the target job's language while every
// checkable detail stays true. A clause may be reworded, reordered and framed
// for the job, but it must share most of its substance with the candidate's
// own facts, and these must come from them verbatim: numbers, named
// technologies, negations, and claims of ownership or mastery ("主导",
// "精通"). The candidate can state any of those in chat, which saves them as
// facts first.
function canonical(text) {
  return String(text || '').toLowerCase()
    .replace(/构建|搭建|编写|撰写|研发|实现|完成|写了?|做了?/g,'开发').replace(/采用|基于|运用|利用|借助|用了?(?!户)/g,'使用')
    .replace(/功能实现/g,'实现功能');
}

const ESCALATIONS = [
  /独立(?:负责|完成|开发|设计|实现)|一人(?:负责|完成)/,
  /主导|牵头|领导|带领|带队|统筹|负责人|\bowner\b/,
  /精通|熟练掌握|深入理解|专家/,
];
const NEGATION = /没有|尚未|未|不会|不熟/;
const NUMBER = /(?<![\d.])(\d+(?:\.\d+)?)\s*(%|％|倍|万|千|亿|k|w|人|个|天|周|月|年|ms|qps|次|秒|分钟|小时)?/g;
const LATIN = /[a-z][a-z0-9+#.-]*[a-z0-9+#]|[a-z]/g;

const latinTokens = text => [...canonical(text).matchAll(LATIN)].map(match => match[0]);
const numbers = text => [...canonical(text).matchAll(NUMBER)].map(match => ({ value: Number(match[1]), unit: (match[2] || '').replace('％', '%') }));
function hasLatin(source, token) {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9+#])`).test(source);
}
const hasNumber = (sourceNumbers, number) => sourceNumbers.some(item => item.value === number.value && (!number.unit || item.unit === number.unit));
// Resume framing words ("具备…经验", "相关能力") carry no fact of their own.
const FRAMING = /具备|拥有|相关|丰富的?|扎实的?|良好的?|开发经验|项目经验|实践经验|经验|能力|熟练使用|熟悉|掌握/g;
// Function words and the speaker ("由我", "本人", "都是") join content words
// without adding meaning; they split runs so they do not dilute the overlap.
const FUNCTION_WORDS = /本人|一个人|[与和及的了是都均由我并且等]/g;
function cjkGrams(text, { singles = true } = {}) {
  const grams = new Set();
  const runs = canonical(text).replace(FRAMING, ' ').replace(FUNCTION_WORDS, ' ').match(/[\u4e00-\u9fff]+/g) || [];
  const substantive = runs.some(run => run.length > 1);
  for (const run of runs) {
    if (run.length === 1 && singles && !substantive) grams.add(run);
    for (let index = 0; index < run.length - 1; index += 1) grams.add(run.slice(index, index + 2));
  }
  return grams;
}

function eligible(fact, field) {
  if (!ACTIVE_STATUSES.has(fact.status)) return false;
  const types = SECTION_TYPES[field.split('.')[0]];
  return !types || types.includes(fact.type);
}
const sourceOf = fact => canonical(fact.sourceQuote || fact.value || '');

// The facts a clause rests on, or [] when it is not grounded.
function supportingFacts(clause, facts) {
  const latin = latinTokens(clause), nums = numbers(clause);
  // Matching numbers or technologies already pin a clause to its fact, so its
  // Chinese wording only needs to share a smaller part.
  const anchored = latin.length > 0 || nums.length > 0;
  const grams = cjkGrams(clause, { singles: !anchored }), threshold = anchored ? 0.25 : 0.4;
  const related = facts.filter(fact => {
    const source = sourceOf(fact);
    if (latin.some(token => hasLatin(source, token)) || nums.some(number => hasNumber(numbers(source), number))) return true;
    const factGrams = cjkGrams(source);
    let shared = 0;
    for (const gram of grams) if (factGrams.has(gram)) shared += 1;
    return shared > 0 && (shared >= 3 || shared / grams.size >= threshold);
  });
  if (!related.length) return [];
  const sources = related.map(sourceOf);
  if (!latin.every(token => sources.some(source => hasLatin(source, token)))) return [];
  const sourceNumbers = sources.flatMap(numbers);
  if (!nums.every(number => hasNumber(sourceNumbers, number))) return [];
  if (grams.size) {
    const known = new Set(sources.flatMap(source => [...cjkGrams(source)]));
    let shared = 0;
    for (const gram of grams) if (known.has(gram)) shared += 1;
    if (shared / grams.size < threshold) return [];
  }
  const value = canonical(clause);
  if (NEGATION.test(value) && !sources.some(source => NEGATION.test(source))) return [];
  if (ESCALATIONS.some(pattern => pattern.test(value) && !sources.some(source => pattern.test(source)))) return [];
  return related;
}

export function factualClaims(content = {}) {
  const claims = [];
  const add = (field,value) => { if (typeof value === 'string' && value.trim()) claims.push({field,claimText:value.trim()}); };
  add('name',content.name);
  add('summary',content.summary);
  for (const [key,value] of Object.entries(content.contact || {})) add(`contact.${key}`,value);
  for (const section of ['education','skills','projects','experience','awards','links']) {
    for (const [index,value] of (Array.isArray(content[section]) ? content[section] : []).entries()) add(`${section}.${index}`,value);
  }
  return claims;
}

function clauses(text) {
  return String(text).split(/[，,；;。：\n]/u).map(value=>value.trim()).filter(Boolean);
}

export function buildClaimEvidence(content,evidencePack = {}) {
  const facts=Array.isArray(evidencePack) ? evidencePack : evidencePack.facts || [];
  const claims=factualClaims(content).map(claim=>{
    const ids=new Set();
    const usable=facts.filter(fact=>eligible(fact,claim.field));
    for (const clause of clauses(claim.claimText)) {
      const supported=supportingFacts(clause,usable);
      if (!supported.length) throw new Error(`简历事实缺少有效证据（${claim.field}）：${clause}`);
      for (const fact of supported) ids.add(fact.factId || fact.id);
    }
    if (!ids.size || ids.has(undefined)) throw new Error(`简历事实缺少证据ID：${claim.field}`);
    return {...claim,factIds:[...ids]};
  });
  verifyClaimEvidence(content,claims,facts);
  return claims;
}

export function verifyClaimEvidence(content,claims,facts) {
  const expected=factualClaims(content);
  if(!expected.length) throw new Error('简历缺少可核验的事实内容。');
  const actual=Array.isArray(claims) ? claims : [];
  const active=new Map((facts || []).filter(f=>ACTIVE_STATUSES.has(f.status)).map(f=>[f.factId || f.id,f]));
  if (actual.length !== expected.length) throw new Error('简历事实证据覆盖不完整。');
  for (const claim of expected) {
    const link=actual.find(item=>item.field===claim.field && item.claimText===claim.claimText);
    if (!link || !Array.isArray(link.factIds) || !link.factIds.length) throw new Error(`简历事实缺少证据：${claim.field}`);
    const linked=link.factIds.map(id=>active.get(id));
    if (linked.some(f=>!f)) throw new Error(`简历事实引用不存在、非当前求职者或已失效证据：${claim.field}`);
    const usable=linked.filter(fact=>eligible(fact,claim.field));
    for (const clause of clauses(claim.claimText)) {
      if (!supportingFacts(clause,usable).length) throw new Error(`简历事实未获来源证据支持：${claim.field} ${clause}`);
    }
  }
  return true;
}
