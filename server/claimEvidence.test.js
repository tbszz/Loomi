import assert from 'node:assert/strict';
import { test } from 'node:test';

await test('separate skill tokens keep word boundaries without accepting Java from JavaScript', async () => {
  const { buildClaimEvidence } = await import('./claimEvidence.js');
  const facts = [{ factId: 'skills', type: 'skill', value: 'React TypeScript JavaScript', sourceQuote: 'React TypeScript JavaScript', status: 'verified' }];
  assert.doesNotThrow(() => buildClaimEvidence({ skills: ['React', 'TypeScript'] }, { facts }));
  assert.throws(() => buildClaimEvidence({ skills: ['Java'] }, { facts }), /证据/);
});

await test('claims cover identity, contact, summary and every rendered factual section', async () => {
  const {buildClaimEvidence,verifyClaimEvidence} = await import('./claimEvidence.js');
  const content = {name:'张三',contact:{email:'zhang@example.com'},summary:'使用 React 构建页面；实现搜索功能',education:['某大学本科'],skills:['React'],projects:['实现搜索功能，使用 React 开发页面'],experience:[],awards:[]};
  const facts = [ ['identity','张三'],['contact','zhang@example.com'],['project','参与项目，使用 React 开发页面，实现搜索功能'],['education','某大学本科'],['skill','React'] ].map(([type,value],index)=>({factId:`f${index}`,type,value,sourceQuote:value,status:'user_asserted'}));
  const claims=buildClaimEvidence(content,{facts});
  assert.ok(claims.some(c=>c.field==='name'));
  assert.ok(claims.some(c=>c.field==='contact.email'));
  assert.ok(claims.some(c=>c.field==='summary'));
  assert.ok(claims.every(c=>c.factIds.length));
  assert.doesNotThrow(()=>verifyClaimEvidence(content,claims,facts));
  assert.throws(()=>verifyClaimEvidence({...content,summary:'独立负责架构'},claims,facts),/证据|claim|事实/);
});

await test('a project title and sourced description can be joined with a colon', async () => {
  const { buildClaimEvidence } = await import('./claimEvidence.js');
  const facts = ['校园商品平台', '使用 React 开发搜索页面'].map((sourceQuote, index) => ({ factId: `p${index}`, type: 'project', sourceQuote, status: 'verified' }));
  assert.deepEqual(buildClaimEvidence({ projects: ['校园商品平台：使用 React 开发搜索页面'] }, { facts })[0].factIds.sort(), ['p0','p1']);
});

await test('similar text does not prove inflated responsibility, swapped metrics, negation or new technology', async () => {
  const {buildClaimEvidence} = await import('./claimEvidence.js');
  const facts=[{factId:'p',type:'project',value:'参与项目使用 React 开发页面，团队有20人，性能提升30%。',sourceQuote:'参与项目使用 React 开发页面，团队有20人，性能提升30%。',status:'user_asserted'}];
  for(const text of ['独立负责项目使用 React 开发页面','参与项目使用 React 和 Docker 开发页面','性能提升20%','熟练掌握 React','未参与项目使用 React 开发页面']) {
    assert.throws(()=>buildClaimEvidence({projects:[text]}, {facts}),/证据|事实/,text);
  }
});

await test('missing, disabled, foreign and uncovered evidence fails verification', async () => {
  const {buildClaimEvidence,verifyClaimEvidence} = await import('./claimEvidence.js');
  const fact={factId:'f',type:'skill',value:'React',sourceQuote:'React',status:'user_asserted'};
  const content={skills:['React']};
  const claims=buildClaimEvidence(content,{facts:[fact]});
  assert.throws(()=>verifyClaimEvidence(content,[{...claims[0],factIds:[]}],[fact]),/证据|事实/);
  assert.throws(()=>verifyClaimEvidence(content,[{...claims[0],factIds:['foreign']}],[fact]),/证据|事实/);
  assert.throws(()=>verifyClaimEvidence(content,claims,[{...fact,status:'disabled'}]),/证据|事实/);
  assert.throws(()=>verifyClaimEvidence(content,[],[fact]),/证据|事实/);
});

await test('true experience can be reframed in the target job language', async () => {
  const {buildClaimEvidence} = await import('./claimEvidence.js');
  const facts=[
    {factId:'p',type:'project',sourceQuote:'参与校园二手平台项目，使用 React 开发页面，实现搜索功能，页面加载从 3 秒降到 1.2 秒。',status:'user_asserted'},
    {factId:'o',type:'project',sourceQuote:'搜索模块是我一个人做的，独立负责搜索模块的前后端。',status:'user_asserted'}
  ];
  for (const text of ['基于 React 实现商品搜索页面','页面加载耗时从 3 秒优化至 1.2 秒','独立负责搜索模块前后端开发','校园二手平台：搭建 React 前端页面并实现搜索功能']) {
    assert.doesNotThrow(()=>buildClaimEvidence({projects:[text]},{facts}),text);
  }
  for (const text of ['页面加载从 3 秒降到 0.5 秒','基于 Vue 实现商品搜索页面','主导校园二手平台架构设计','日活用户突破 10 万','负责公司核心交易系统的微服务改造']) {
    assert.throws(()=>buildClaimEvidence({projects:[text]},{facts}),/证据|事实/,text);
  }
});

await test('summary framing around a true fact is not a new fact', async () => {
  const {buildClaimEvidence} = await import('./claimEvidence.js');
  const facts=[{factId:'p',type:'project',sourceQuote:'参与项目开发，使用 React 和 TypeScript 开发前端页面，后端用 Node.js 写了几个接口',status:'user_asserted'}];
  for (const text of ['有 Node.js 接口编写经验','具备 React 与 TypeScript 开发经验']) assert.doesNotThrow(()=>buildClaimEvidence({summary:text},{facts}),text);
  for (const text of ['具备 Kubernetes 运维经验','精通 Node.js 高并发架构','有 3 年 React 开发经验']) assert.throws(()=>buildClaimEvidence({summary:text},{facts}),/证据|事实/,text);
});

await test('a confirmed metric can back a project or experience bullet, never a skill', async () => {
  const {buildClaimEvidence} = await import('./claimEvidence.js');
  const facts=[{factId:'m',type:'metric',sourceQuote:'搜索页首屏加载从 3 秒优化到 1.2 秒',status:'user_asserted'}];
  assert.doesNotThrow(()=>buildClaimEvidence({projects:['搜索页首屏加载由 3 秒优化至 1.2 秒']},{facts}));
  assert.doesNotThrow(()=>buildClaimEvidence({experience:['搜索页首屏加载由 3 秒优化至 1.2 秒']},{facts}));
  assert.throws(()=>buildClaimEvidence({education:['搜索页首屏加载由 3 秒优化至 1.2 秒']},{facts}),/证据|事实/);
});

await test('function words and pronouns do not decide whether a reworded clause is grounded', async () => {
  const {buildClaimEvidence} = await import('./claimEvidence.js');
  const facts=[{factId:'e',type:'experience',sourceQuote:'协助完成组件库的组件开发和单元测试',status:'user_asserted'},{factId:'p',type:'project',sourceQuote:'搜索模块是我一个人独立负责的，前后端都是我做的',status:'user_asserted'}];
  assert.doesNotThrow(()=>buildClaimEvidence({experience:['参与组件库组件开发与单元测试']},{facts}));
  assert.doesNotThrow(()=>buildClaimEvidence({projects:['前后端均由本人开发']},{facts}));
  assert.throws(()=>buildClaimEvidence({projects:['主导前后端架构设计与技术选型']},{facts}),/证据|事实/);
  assert.throws(()=>buildClaimEvidence({experience:['负责组件库的发布流程与版本管理']},{facts}),/证据|事实/);
});
