'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const us = require('../userscript/translate.user.js');
const { CALLER_LIMITS } = require('../plamo-translate');

// 假頁面工具只取 userscript-webpage-browser.test.js 第一個測試之前的段落，不複製一份（plans/yakuru-web-backlog4.md 批 1）
const TOOLS_FILE = path.join(__dirname, 'userscript-webpage-browser.test.js');
const toolsSource = fs.readFileSync(TOOLS_FILE, 'utf8');
const { makeEnv, reply, settle, trigger, click, paired, TRANSLATION, SETTINGS, markEcho, sentItems, stripMarks, textsUnder, pageSnap, snap, byId, noLeak } = new Function('require', '__dirname',
  `${toolsSource.slice(0, toolsSource.search(/^test\(/m))}\nreturn { makeEnv, reply, settle, trigger, click, paired, TRANSLATION, SETTINGS, markEcho, sentItems, stripMarks, textsUnder, pageSnap, snap, byId, noLeak };`)(require, __dirname);

const MODEL = (model, dual) => (dual ? SETTINGS : TRANSLATION)({ models: { webpage: model }, webpage: { immediateChars: 99999 } });
const TIMEOUT = { error: { code: 'TIMEOUT', message: 'x' } };
const good = (it) => (it.units
  ? { id: it.id, text: it.text.split(/(⟦\/?\d+⟧)/).map((s) => (/[A-Za-z]/.test(s) ? s.replace(/\S/, '譯:$&') : s)).join(''), inline: true }
  : markEcho({ body: { items: [it] } }).items[0]);
const answer = (rec, bad) => ({ items: rec.body.items.map((it) => (bad(it) ? { id: it.id, text: it.text, fallback: true, slow: true } : good(it))) });
const lens = (r) => r.body.items.map((it) => stripMarks(it.text).length);
const textsOf = (r) => r.body.items.map((it) => it.text);
const rounds = async (env, respond, max = 60) => {
  let n = 0;
  for (let i = 0; i < max; i++) {
    const live = env.live();
    if (!live.length && !env.clock.timers.size) break;
    for (const r of live) { n++; respond(r); }
    await settle(env);
    env.clock.runTimers(3000);
    await settle(env);
  }
  assert.equal(env.live().length, 0, '有停下來');
  return n;
};
const by504 = (bad) => (r) => (r.body.items.some(bad) ? reply(r, 504, TIMEOUT) : reply(r, 200, answer(r, () => false)));
const bySlow = (bad) => (r) => reply(r, 200, answer(r, bad));

const S = (n) => `Sentence number ${n} talks about something fairly ordinary for a while and then it finally stops here.`;
const LONG = Array.from({ length: 10 }, (_, i) => S(i + 1)).join(' ');
const page = (...build) => (h, dom) => {
  dom.html.setAttribute('lang', 'en');
  dom.body.appendChild(h('main', { id: 'm' }, ...build.map((b) => b(h))));
};
const linkPara = (id, n = 3) => (h) => h('p', { id }, ...Array.from({ length: n }, (_, i) => [
  `${i ? ' ' : ''}Part ${i + 1} of the story mentions `, h('a', { href: `/a${i}` }, `first link ${i + 1}`), ' together with ', h('a', { href: `/b${i}` }, `second link ${i + 1}`), ' before it ends quietly.']).flat());
const textPara = (id, text) => (h) => h('p', { id }, text);
const hasEn = (env, id) => textsUnder(byId(env, id)).filter((t) => /[A-Za-z]{3}/.test(t) && !t.includes('譯:'));

test('WEB_PLAMO_CHUNK_MAX 和伺服器 PLaMo 網頁切片長度（CALLER_LIMITS.webpage.maxChunkChars）相同', () => {
  assert.equal(us.WEB_PLAMO_CHUNK_MAX, CALLER_LIMITS.webpage.maxChunkChars);
});

test('webSentChunks：在句尾切、併到上限；縮寫不切；一句超過上限自己一筆；切不出 2 筆 → null；中文句尾沒有空白也切', () => {
  const c = us.webSentChunks(LONG, 400);
  assert.ok(c.parts.length >= 3);
  assert.ok(c.parts.every((s) => s.length <= 400 && /here\.$/.test(s)));
  assert.equal(us.webMarkJoin(c.tmpl, c.parts), LONG, '原文接回來一字不差');
  assert.equal(us.webSentChunks('Short one. Short two.', 400), null);
  const abbr = us.webSentChunks('He met Dr. Smith in the U.S. army. Then he left.', 20);
  assert.deepEqual(abbr.parts, ['He met Dr. Smith in the U.S. army.', 'Then he left.']);
  const big = us.webSentChunks(`First one. Long ${'word '.repeat(100).trim()}. Last one.`, 400);
  assert.equal(big.parts.length, 3);
  assert.ok(big.parts[1].length > 400);
  assert.deepEqual(us.webSentChunks('これは一文目です。「二文目です。」三文目です。', 10), { parts: ['これは一文目です。', '「二文目です。」', '三文目です。'], tmpl: [0, 1, 2] });
  assert.equal(us.webSentChunks('', 400), null);
});

test('matchWebItems：slow 只在退回原文的那筆留下來', () => {
  const sent = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(us.matchWebItems(sent, [{ id: 'a', text: 'x', fallback: true, slow: true }, { id: 'b', text: 'y', slow: true }, { id: 'c', text: 'z', fallback: true, slow: 1 }]),
    [{ id: 'a', text: 'x', fallback: true, slow: true }, { id: 'b', text: 'y' }, { id: 'c', text: 'z', fallback: true }]);
});

for (const [name, how] of [['整筆 504', by504], ['單段 slow', bySlow]]) {
  test(`PLaMo ${name}：有連結的長段落 → 切成句段送，不送同一份、不送更長的舊格式；全部有譯文；還原逐節點相同；再點不重送`, async () => {
    const env = makeEnv({ gmStore: paired(), page: page(linkPara('p')) });
    const before = pageSnap(env);
    const kids = [...byId(env, 'p').childNodes];
    await trigger(env, MODEL('plamo'));
    assert.equal(sentItems(env).length, 1);
    const whole = stripMarks(sentItems(env)[0].text).length;
    await rounds(env, how((it) => stripMarks(it.text).length > 150));
    const later = env.syncs().slice(1);
    assert.equal(later.flatMap((r) => r.body.items).length, 3, '三句各一筆');
    for (const r of later) for (const n of lens(r)) assert.ok(n < whole / 2);
    assert.deepEqual(hasEn(env, 'p'), []);
    const n = env.syncs().length;
    click(env);
    await settle(env);
    assert.equal(pageSnap(env), before);
    assert.deepEqual([...byId(env, 'p').childNodes], kids);
    assert.equal(env.clock.timers.size, 0);
    click(env);
    await settle(env);
    assert.equal(env.syncs().length, n, '再點從對照表重現');
    assert.deepEqual(hasEn(env, 'p'), []);
    assert.deepEqual(env.by('web-error'), []);
    noLeak(env, 'Part 1 of the story');
  });

  for (const dual of [false, true]) {
    test(`PLaMo ${name}：${dual ? '雙語模式（含連結）' : '僅譯文、單一文字節點'}的長純文字 → 分成每筆 ≤400 字的幾筆，譯文照原順序接回；還原相同；再點不重送`, async () => {
      const long = dual ? (h) => h('p', { id: 'p' }, `${LONG} `, h('a', { href: '/x' }, 'A closing link'), ' ends this one.') : textPara('p', LONG);
      const env = makeEnv({ gmStore: paired(), page: page(long) });
      const before = pageSnap(env);
      await trigger(env, MODEL('plamo', dual));
      assert.equal(sentItems(env).length, 1);
      await rounds(env, how((it) => it.text.length > 400));
      const later = env.syncs().slice(1);
      const texts = later.flatMap(textsOf);
      assert.ok(texts.length >= 3);
      assert.ok(texts.every((t) => t.length <= 400));
      assert.equal(texts.join(' '), dual ? `${LONG} A closing link ends this one.` : LONG);
      const want = texts.map((t) => `譯:${t}`).join(' ');
      const shown = () => (dual ? env.dom.document.querySelectorAll('[data-imt-tr]').map((e) => e.textContent) : textsUnder(byId(env, 'p')));
      assert.deepEqual(shown(), [want]);
      const n = env.syncs().length;
      click(env);
      await settle(env);
      assert.equal(pageSnap(env), before);
      click(env);
      await settle(env);
      assert.equal(env.syncs().length, n);
      assert.deepEqual(shown(), [want]);
      assert.deepEqual(env.by('web-error'), []);
    });
  }

  test(`PLaMo 一律 ${name}：次數有上限、最後停下來、保留原文；網站把同樣的內容重建也不會從頭再來`, async () => {
    const env = makeEnv({ gmStore: paired(), page: page(linkPara('p'), textPara('q', LONG)) });
    const before = snap(byId(env, 'm'));
    await trigger(env, MODEL('plamo'));
    const n = await rounds(env, how(() => true));
    assert.ok(n > 4 && n <= 24, `送了 ${n} 次`);
    assert.equal(snap(byId(env, 'm')), before);
    const counts = new Map();
    for (const r of env.syncs()) { const k = textsOf(r).join('|'); counts.set(k, (counts.get(k) || 0) + 1); }
    assert.ok(Math.max(...counts.values()) <= 3, '同一份內容：第一次、單獨、原樣再送，各最多一次');
    const p = byId(env, 'p');
    for (let i = 0; i < 3; i++) {
      const last = p.childNodes[p.childNodes.length - 1];
      const text = last.nodeValue;
      last.remove();
      p.appendChild(new env.dom.Text(text));
      await settle(env);
      env.clock.runTimers(3000);
      await settle(env);
      const again = await rounds(env, how(() => true));
      assert.ok(again <= 6, `第 ${i + 1} 次重建送了 ${again} 次`);
    }
    assert.deepEqual(env.by('web-error'), []);
  });
}

test('PLaMo 句段自己又 slow → 不再切句、改逐塊 → 原樣再送一次 → 停', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(linkPara('p')) });
  await trigger(env, MODEL('plamo'));
  await rounds(env, bySlow((it) => /Part 2|second link 2/.test(it.text) || stripMarks(it.text).length > 150));
  const about2 = env.syncs().map((r) => textsOf(r).filter((t) => /Part 2/.test(t))).filter((l) => l.length).map((l) => stripMarks(l[0]));
  assert.equal(about2.length, 4);
  assert.ok(/Part 1/.test(about2[0]), '整段');
  assert.ok(/^Part 2.*quietly\.$/.test(about2[1]), '句段');
  assert.deepEqual(about2.slice(2), ['Part 2 of the story mentions', 'Part 2 of the story mentions'], '逐塊、原樣再送一次');
  assert.ok(textsUnder(byId(env, 'p')).some((t) => /譯:.*Part 3/.test(t)), '其他句段照常寫回');
  assert.deepEqual(env.by('web-ease').map((d) => d.step), ['cut', 'nodes', 'again', 'stop']);
});

test('PLaMo 短段落（切不了、只有一個文字節點）slow → 原樣再送一次；成功就寫回', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(textPara('p', 'Only one short sentence here.')) });
  await trigger(env, MODEL('plamo'));
  let k = 0;
  await rounds(env, (r) => bySlow(() => k++ === 0)(r));
  assert.equal(env.syncs().length, 2);
  assert.deepEqual(textsOf(env.syncs()[1]), textsOf(env.syncs()[0]));
  assert.deepEqual(textsUnder(byId(env, 'p')), ['譯:Only one short sentence here.']);
});

test('PLaMo 多段的批次 504 → 等 3 秒、每段自己一批；都翻得出來就到此為止', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(...[1, 2, 3].map((n) => textPara(`p${n}`, `Short paragraph number ${n} here.`))) });
  await trigger(env, MODEL('plamo'));
  assert.deepEqual(env.live().map((r) => r.body.items.length), [3]);
  reply(env.live()[0], 504, TIMEOUT);
  await settle(env);
  assert.equal(env.live().length, 0, '等 3 秒');
  await rounds(env, by504(() => false));
  assert.deepEqual(env.syncs().slice(1).map((r) => r.body.items.length), [1, 1, 1]);
  for (const n of [1, 2, 3]) assert.deepEqual(textsUnder(byId(env, `p${n}`)), [`譯:Short paragraph number ${n} here.`]);
});

test('PLaMo 單獨送過的段落再送時不和別段併成一批（不會被別段拖到逾時）', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(...[1, 2, 3].map((n) => textPara(`p${n}`, `Short paragraph number ${n} here.`))) });
  await trigger(env, MODEL('plamo'));
  await rounds(env, by504(() => true));
  assert.deepEqual(env.syncs().map((r) => r.body.items.length), [3, 1, 1, 1, 1, 1, 1]);
});

for (const model of ['haiku', 'google']) {
  test(`${model} 504 → 照舊整批原樣重送一次、再逾時就停；帶不帶 slow 都照舊`, async () => {
    const env = makeEnv({ gmStore: paired(), page: page(linkPara('p'), textPara('q', LONG)) });
    await trigger(env, MODEL(model));
    const first = env.live().map((r) => r.body);
    const n = await rounds(env, by504(() => true));
    assert.equal(n, first.length * 2);
    for (const r of env.syncs().slice(first.length)) assert.ok(first.some((b) => JSON.stringify(b) === JSON.stringify(r.body)), '內容逐字相同');
    const b = makeEnv({ gmStore: paired(), page: page(textPara('q', LONG)) });
    await trigger(b, MODEL(model));
    assert.equal(await rounds(b, bySlow(() => true)), 1);
    assert.deepEqual(b.by('web-ease'), []);
  });
}

test('PLaMo 改送過之後伺服器改由 Google 翻 → 再點一次送出的內容和沒逾時過的一樣（整段、不切句）', async () => {
  const build = page(linkPara('p'), textPara('q', LONG));
  const viaGoogle = { ...MODEL('plamo'), meta: { webpageEngine: 'google' } };
  const env = makeEnv({ gmStore: paired(), page: build });
  await trigger(env, MODEL('plamo'));
  await rounds(env, bySlow((it) => stripMarks(it.text).length > 400 || (stripMarks(it.text).length > 150 && !!it.units)));
  assert.deepEqual(env.by('web-ease').map((d) => d.step).sort(), ['cut', 'sents'], '前提：兩段都改送過');
  byId(env, 'm').appendChild(env.h('p', { id: 'late' }, 'One more paragraph shows up later.'));
  await settle(env);
  env.clock.runTimers(3000);
  env.ioFire();
  await settle(env);
  await rounds(env, (r) => reply(r, 200, { ...answer(r, () => false), fallback: 'google' }));
  assert.deepEqual(env.by('web-engine').map((d) => [d.from, d.to]), [['plamo', 'google']], '前提：換了引擎');
  byId(env, 'late').remove();
  click(env);
  await settle(env);
  const n = env.syncs().length;
  await trigger(env, viaGoogle);
  const clean = makeEnv({ gmStore: paired(), page: build });
  await trigger(clean, viaGoogle);
  const shapes = (reqs) => reqs.flatMap((r) => r.body.items.map(({ id, ...o }) => o));   // eslint-disable-line no-unused-vars
  assert.equal(shapes(clean.syncs()).length, 2);
  assert.deepEqual(shapes(env.syncs().slice(n)), shapes(clean.syncs()));
});

test('PLaMo 沒有 slow 的退回原文照舊：有連結的 → 舊格式 → 逐塊；純文字 → 停', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(linkPara('p'), textPara('q', LONG)) });
  await trigger(env, MODEL('plamo'));
  await rounds(env, (r) => reply(r, 200, { items: r.body.items.map((it) => (it.units || it.marks || it.text === LONG ? { id: it.id, text: it.text, fallback: true } : good(it))) }));
  const mine = env.syncs().map((r) => r.body.items.filter((it) => !it.text.startsWith('Sentence'))).filter((l) => l.length);
  assert.deepEqual(mine.map((l) => (l[0].units ? 'u' : l[0].marks ? 'm' : 'n')), ['u', 'm', 'n']);
  assert.equal(sentItems(env).filter((it) => it.text.startsWith('Sentence')).length, 1);
  assert.deepEqual(env.by('web-ease'), []);
});

test('等 3 秒的時候還原、或伺服器回 401 停下來 → 沒有留下計時器、不再送', async () => {
  for (const stop of ['restore', 'halt']) {
    const env = makeEnv({ gmStore: paired(), page: page(linkPara('p'), ...(stop === 'halt' ? Array.from({ length: 10 }, (_, i) => textPara(`x${i}`, `${S(i)} ${S(i + 50)}`)) : [])) });
    const before = pageSnap(env);
    await trigger(env, MODEL('plamo'));
    const live = env.live();
    reply(live[0], 504, TIMEOUT);
    await settle(env);
    if (stop === 'restore') click(env);
    else { assert.ok(live.length > 1, '前提：同時兩批'); reply(live[1], 401, { error: { code: 'UNAUTHORIZED', message: 'x' } }); }
    await settle(env);
    const n = env.syncs().length;
    assert.ok(![...env.clock.timers.values()].some((x) => x.ms === 3000), stop);
    env.clock.runTimers(60000);
    await settle(env);
    assert.equal(env.syncs().length, n, stop);
    if (stop === 'restore') assert.equal(pageSnap(env), before);
  }
});

test('網站換掉文字 → 次數重設：新的字照整段送、逾時再改送法', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(textPara('p', LONG)) });
  await trigger(env, MODEL('plamo'));
  await rounds(env, bySlow(() => true));
  const n = env.syncs().length;
  const next = LONG.replace(/Sentence/g, 'Statement');
  byId(env, 'p').childNodes[0].nodeValue = next;
  await settle(env);
  env.clock.runTimers(3000);
  await settle(env);
  await rounds(env, bySlow((it) => it.text.length > 400));
  const later = env.syncs().slice(n).flatMap(textsOf);
  assert.equal(later[0], next);
  assert.equal(later.slice(1).join(' '), next);
  assert.ok(textsUnder(byId(env, 'p'))[0].startsWith('譯:Statement'));
});

test('等 3 秒的時候伺服器改由 Google 翻 → 不改送法，照舊原樣重送', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(linkPara('p', 12), textPara('q', `${LONG} ${LONG}`)) });
  await trigger(env, MODEL('plamo'));
  const live = env.live();
  assert.equal(live.length, 2, '前提：同時兩批');
  assert.equal(live[0].body.items.length, 1);
  reply(live[0], 504, TIMEOUT);
  reply(live[1], 200, { ...answer(live[1], () => false), fallback: 'google' });
  await settle(env);
  assert.deepEqual(env.by('web-engine').map((d) => d.to), ['google'], '前提：換了引擎');
  env.clock.runTimers(3000);
  await settle(env);
  assert.deepEqual(env.live().map((r) => r.body.items), [live[0].body.items]);
  assert.deepEqual(env.by('web-ease'), []);
});

// ---- 批 2：同一個元素裡好幾個句段各自搬動（plans/yakuru-web-backlog4.md 批 2）----
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta'];
const M = (n, s) => `⟦${n}⟧${s}⟦/${n}⟧`;
const piecePara = (h) => h('p', { id: 'p' }, ...NAMES.map((name, i) => {
  const k = name[0].toLowerCase();
  return [`${i ? ' ' : ''}${name} `, h('a', { href: `/${k}1`, id: `${k}1` }, `${name} first`), ' and ', h('a', { href: `/${k}2`, id: `${k}2` }, `${name} second`), ' here.',
    ...[1, 2, 3, 4, 5].map((n) => h('sup', { class: 'reference' }, h('a', { href: `#c${i * 5 + n}` }, h('span', {}, '['), String(i * 5 + n), h('span', {}, ']'))))];
}).flat(), ' Omega ', h('span', { class: 'texhtml' }, h('i', {}, 'N'), h('sub', {}, 'A')), ' closes.');
const pieceServer = (rec, still = []) => ({ items: rec.body.items.map((it) => {
  if (!it.units) return good(it);
  const units = [...it.text.matchAll(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g)];
  if (units.length !== 7) return { id: it.id, text: it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧|[A-Za-z]+/g, (m, n, x) => (!n ? `譯:${m}` : (it.asIs || []).includes(Number(n)) ? m : M(n, `譯:${x}`))), inline: true };
  const [x, y] = units.map((m) => `譯:${m[2]}`);
  const cites = units.slice(2).map((m) => m[0]).join('');
  return { id: it.id, inline: true, text: still.some((w) => it.text.startsWith(w)) ? `前${M(1, x)}中${M(2, y)}後${cites}` : `前${M(2, y)}中${M(1, x)}後${cites}尾` };
}) });
const answerPieces = (env, still) => rounds(env, (r) => reply(r, 200, pieceServer(r, still)));
const bodyText = (el) => el.textContent.replace(/ (譯:)?Omega .*$/, '');
const linkIds = (el) => el.childNodes.filter((c) => c.nodeType === 1 && /^[abgd][12]$/.test(c.id)).map((c) => c.id).join(' ');
const cites5 = (i) => [1, 2, 3, 4, 5].map((n) => `[${i * 5 + n}]`).join('');
const shownPiece = (i) => `${i ? ' ' : ''}前譯:${NAMES[i]} second中譯:${NAMES[i]} first後${cites5(i)}尾`;
const srcPiece = (i, name = NAMES[i]) => `${i ? ' ' : ''}${name} ${NAMES[i]} first and ${NAMES[i]} second here.${cites5(i)}`;
const pieceEnv = async (still, extra = []) => {
  const env = makeEnv({ gmStore: paired(), page: page(piecePara, ...extra) });
  const p = byId(env, 'p');
  const o = { env, p, before: pageSnap(env), kids: [...p.childNodes] };
  assert.ok(textsUnder(p).length > 60, '前提：會切成句段');
  await trigger(env, MODEL('plamo'));
  await answerPieces(env, still);
  assert.deepEqual(env.by('web-piece').map((d) => d.pieces), [5], '前提：5 個句段');
  return o;
};
const restored = async ({ env, p, before, kids }) => {
  click(env);
  assert.equal(env.clock.timers.size, 0);
  await settle(env);
  assert.deepEqual([...p.childNodes], kids, '子節點逐一相同');
  assert.equal(pageSnap(env), before);
  assert.deepEqual(env.by('web-error'), []);
};
const busy = (env) => env.by('web-inline').filter((d) => d.why === 'busy').length;

test('同一段的 4 個句段都要搬、都有新建的字（交界也有）→ 各送一次、都照譯文語序；還原逐節點相同；再點不重送', async () => {
  const o = await pieceEnv();
  const { env, p } = o;
  assert.equal(bodyText(p), NAMES.map((_, i) => shownPiece(i)).join(''));
  assert.equal(linkIds(p), 'a2 a1 b2 b1 g2 g1 d2 d1');
  assert.equal(busy(env), 0);
  assert.equal(sentItems(env).length, 5);
  assert.deepEqual(sentItems(env).slice(0, 4).map((it) => it.units), [7, 7, 7, 7]);
  await restored(o);
  const n = env.syncs().length;
  click(env);
  await settle(env);
  assert.equal(bodyText(p), NAMES.map((_, i) => shownPiece(i)).join(''));
  assert.equal(env.syncs().length, n);
  await restored(o);
});

test('不用搬的句段夾在要搬的句段中間 → 只寫字、照原順序；還原相同', async () => {
  const o = await pieceEnv(['Beta']);
  assert.equal(linkIds(o.p), 'a2 a1 b1 b2 g2 g1 d2 d1');
  assert.equal(busy(o.env), 0);
  await restored(o);
});

for (const i of [0, 1, 3]) {
  test(`網站改了第 ${i + 1} 個句段的字 → 只有它還原、重送、再搬；其他句段的節點一個都沒被碰`, async () => {
    const o = await pieceEnv();
    const { env, p, kids } = o;
    const others = NAMES.map((_, k) => shownPiece(k));
    const mine = new Set(kids.slice(i * 10, i * 10 + 10));
    const touched = [];
    const real = p.insertBefore.bind(p);
    p.insertBefore = (c, ref) => { touched.push(c); return real(c, ref); };
    const n = env.syncs().length;
    const head = kids[i * 10];
    head.nodeValue = `${i ? ' ' : ''}Changed `;
    await settle(env);
    const wait = others.slice();
    wait[i] = srcPiece(i, 'Changed');
    assert.equal(bodyText(p), wait.join(''), '在路上：這一段是原文原順序，其他段照樣是搬過的譯文');
    assert.equal(env.live().flatMap((r) => r.body.items).length, 1);
    await answerPieces(env);
    assert.equal(bodyText(p), others.join(''));
    assert.equal(env.syncs().length, n + 1);
    assert.ok(touched.every((c) => mine.has(c) || (c.nodeType === 3 && c.nodeValue === '尾')), '只動自己的節點');
    click(env);
    await settle(env);
    assert.deepEqual([...p.childNodes], kids);
    assert.equal(bodyText(p), NAMES.map((_, k) => srcPiece(k, k === i ? 'Changed' : undefined)).join(''));
    assert.deepEqual(env.by('web-error'), []);
  });
}

const SITE = {
  在兩段之間插入: (env, p, kids) => { const x = env.h('span', { id: 'new' }, ' Inserted words here.'); p.insertBefore(x, kids[10]); return { added: x }; },
  刪掉第一段的連結: (env, p, kids) => { p.removeChild(kids[1]); return { gone: kids[1] }; },
  把第一段的連結換成新的: (env, p, kids) => { const x = env.h('a', { href: '/new', id: 'new' }, 'Replaced link'); p.replaceChild(x, kids[1]); return { added: x, gone: kids[1] }; },
  把第一段的連結搬去別段: (env, p, kids) => { byId(env, 'q').appendChild(kids[3]); return { gone: kids[3] }; },
};
for (const [what, act] of Object.entries(SITE)) {
  for (const early of [true, false]) {
    test(`第二個句段還在路上時網站${what}，${early ? '譯文馬上回來' : '網頁變動處理完譯文才回來'} → 全部重新翻好、沒有殘留；還原後原本的節點照原順序、沒有新建的字`, async () => {
      const { env, p, kids } = await pieceEnv([], [textPara('q', 'Another paragraph stands here.')]);
      kids[10].nodeValue = ' Changed ';
      await settle(env);
      const r = env.live()[0];
      const { added, gone } = act(env, p, kids);
      if (!early) await settle(env);
      if (!r.aborted) reply(r, 200, pieceServer(r));
      await settle(env);
      env.ioFire();
      await answerPieces(env);
      assert.deepEqual(hasEn(env, 'm'), []);
      assert.match(linkIds(p), /b2 b1 g2 g1 d2 d1$/, '其他句段都照譯文語序');
      for (const k of [1, 2, 3]) assert.ok(p.textContent.includes(shownPiece(k)), `第 ${k + 1} 段完整`);
      assert.equal(p.textContent.split('尾').length - 1, p.childNodes.filter((c) => c.nodeType === 3 && c.nodeValue === '尾').length, '沒有黏在別的字上');
      assert.deepEqual(env.by('web-inline').filter((d) => d.fight), []);
      click(env);
      assert.equal(env.clock.timers.size, 0);
      await settle(env);
      const now = [...p.childNodes];
      assert.deepEqual(now.filter((c) => c !== added), kids.filter((c) => c !== gone));
      if (added) assert.ok(now.includes(added) && now.indexOf(added) <= now.indexOf(kids[10]), '網站插進來的留在附近');
      assert.ok(!/[譯前中後尾]/.test(byId(env, 'm').textContent));
      assert.deepEqual(env.by('web-error'), []);
    });
  }
}

test('網站把整段排回原順序 → 每個句段都從對照表再搬一次、不重送、一次變動只算一次相爭；一直排回去最後會停', async () => {
  const o = await pieceEnv();
  const { env, p, kids } = o;
  const n = env.syncs().length;
  const back = () => { for (const c of [...p.childNodes]) if (!kids.includes(c)) p.removeChild(c); for (const c of kids) p.appendChild(c); };
  back();
  await settle(env);
  assert.equal(bodyText(p), NAMES.map((_, i) => shownPiece(i)).join(''));
  assert.equal(env.syncs().length, n);
  assert.deepEqual(env.by('web-inline').filter((d) => d.fight), []);
  for (let i = 0; i < 12; i++) { back(); await settle(env); await answerPieces(env); }
  assert.deepEqual([...p.childNodes], kids, '不再搬');
  assert.deepEqual(hasEn(env, 'p'), []);
  await restored(o);
});

test('網站弄亂順序之後馬上還原 → 沒有留下計時器與譯文，節點照原順序', async () => {
  const o = await pieceEnv();
  o.p.appendChild(o.kids[1]);
  await restored(o);
});

test('第二個句段搬到一半丟例外 → 只有它退回原順序、改舊格式；其他句段照樣是搬過的；還原相同', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(piecePara) });
  const p = byId(env, 'p');
  const o = { env, p, before: pageSnap(env), kids: [...p.childNodes] };
  const real = p.insertBefore.bind(p);
  let armed = true;
  p.insertBefore = (c, ref) => {
    if (armed && c === o.kids[12]) { armed = false; throw new Error('boom'); }
    return real(c, ref);
  };
  await trigger(env, MODEL('plamo'));
  for (const r of env.live()) reply(r, 200, pieceServer(r));
  await settle(env);
  assert.equal(armed, false, '前提：真的丟過');
  assert.equal(bodyText(p), NAMES.map((_, i) => (i === 1 ? srcPiece(i) : shownPiece(i))).join(''));
  await answerPieces(env);
  assert.equal(linkIds(p), 'a2 a1 b1 b2 g2 g1 d2 d1');
  assert.deepEqual(hasEn(env, 'p'), []);
  assert.deepEqual(env.by('web-inline').filter((d) => d.abort), [{ abort: 1, err: 'Error' }]);
  await restored(o);
});

test('第二個句段搬到一半丟例外、退也退不回去 → 只放棄它；其他句段重新搬好', async () => {
  const env = makeEnv({ gmStore: paired(), page: page(piecePara) });
  const p = byId(env, 'p');
  const kids = [...p.childNodes];
  const real = p.insertBefore.bind(p);
  let broken = false;
  p.insertBefore = (c, ref) => {
    if (c === kids[12]) broken = true;
    if (broken && kids.indexOf(c) >= 10 && kids.indexOf(c) < 20) throw new Error('boom');
    return real(c, ref);
  };
  await trigger(env, MODEL('plamo'));
  await answerPieces(env);
  for (const i of [0, 2, 3]) assert.ok(p.textContent.includes(shownPiece(i)), `第 ${i + 1} 段`);
  assert.equal(env.by('web-fight').length, 1);
  assert.deepEqual(env.by('web-error'), []);
  click(env);
  await settle(env);
  assert.ok(!/[譯前中後尾]/.test(p.textContent));
  assert.equal(p.childNodes.length, kids.length);
});

// ---- 批 3：連結之間的落單字併進前後（plans/yakuru-web-backlog4.md 批 3）----
const jaPage = (...build) => (h, dom) => { page(...build)(h, dom); dom.html.setAttribute('lang', 'ja'); };
const link = (h, id, text) => h('a', { href: `/${id}`, id }, text);
const boxList = (h) => h('div', {}, h('ul', {}, h('li', {}, '出典がまったく示されていません')));
const notice = (h) => h('div', { id: 'box' }, 'この記事には', h('b', {}, '複数の問題があります'), '。',
  h('span', { id: 'hc', class: 'hide-when-compact' }, ' ', link(h, 'l1', '改善'), 'や', link(h, 'l2', 'ノートページ'), 'での議論にご協力ください。', boxList(h)));
const JOINED = '⟦1⟧改善⟦/1⟧や⟦2⟧ノートページ⟦/2⟧での議論にご協力ください。';
const flip = (it) => {
  const u = [...it.text.matchAll(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g)].map((m) => m[2]);
  return `前段${M(2, `譯:${u[1]}`)}以及${M(1, `譯:${u[0]}`)}${u.slice(2).map((x, i) => `、${M(i + 3, `譯:${x}`)}`).join('')}後段`;
};
const jaGood = (it) => (it.units ? { id: it.id, text: flip(it), inline: true } : markEcho({ body: { items: [it] } }).items[0]);
const answerJa = (env, fn = jaGood) => rounds(env, (r) => reply(r, 200, { items: r.body.items.map(fn) }));
const joinEnv = async (build, { model = 'plamo', dual = false, fn } = {}) => {
  const env = makeEnv({ gmStore: paired(), page: jaPage(build) });
  const el = byId(env, 'hc');
  const o = { env, p: el, before: pageSnap(env), kids: [...el.childNodes] };
  await trigger(env, MODEL(model, dual));
  await answerJa(env, fn);
  return o;
};
const allSent = (env) => sentItems(env).map((it) => it.text);
const lines = (el) => el.childNodes.filter((c) => !(c.nodeType === 1 && ['DIV', 'NAV'].includes(c.tagName))).map((c) => c.textContent).join('');

for (const model of ['plamo', 'google', 'haiku']) {
  test(`看板提示框（僅譯文，${model}）：兩個連結、中間 1 個字、後面的句子 → 一段；照譯文語序搬、連結還在也點得到；還原逐節點相同、再翻不重送`, async () => {
    const o = await joinEnv(notice, { model });
    const { env, p, kids } = o;
    const mine = sentItems(env).filter((it) => /改善|ノート|議論|^や$/.test(it.text));
    assert.deepEqual(mine.map((it) => [it.text, it.units]), [[JOINED, 2]]);
    assert.equal(lines(p), ' 前段譯:ノートページ以及譯:改善後段');
    assert.deepEqual(p.childNodes.filter((c) => c.tagName === 'A').map((c) => c.id), ['l2', 'l1']);
    for (const id of ['l1', 'l2']) {
      const a = byId(env, id);
      let hits = 0;
      a.addEventListener('click', () => { hits++; });
      a.fire('click', { isTrusted: true });
      assert.deepEqual([kids.includes(a), a.getAttribute('href'), hits], [true, `/${id}`, 1]);
    }
    assert.ok(textsUnder(byId(env, 'box')).some((s) => s.startsWith('譯:出典')), '清單照樣翻');
    await restored(o);
    const n = env.syncs().length;
    click(env);
    await settle(env);
    assert.equal(lines(p), ' 前段譯:ノートページ以及譯:改善後段');
    assert.equal(env.syncs().length, n);
    await restored(o);
  });
}

test('看板提示框（雙語）→ 一段送純文字，譯文接在句子後面、清單前面；原文節點沒動；還原相同', async () => {
  const o = await joinEnv(notice, { dual: true });
  const { env, p, kids } = o;
  assert.deepEqual(allSent(env).filter((s) => /改善|ノート/.test(s)), ['改善やノートページでの議論にご協力ください。']);
  const trs = p.childNodes.filter((c) => c.nodeType === 1 && c.getAttribute('data-imt-tr') === '1');
  assert.deepEqual(trs.map((c) => c.textContent), ['譯:改善やノートページでの議論にご協力ください。']);
  assert.equal(trs[0].nextSibling, kids[kids.length - 1]);
  assert.deepEqual(p.childNodes.filter((c) => c !== trs[0]), kids);
  await restored(o);
});

test('併成一段但標記對不上 → 舊格式 → 逐塊，中間那個字也有翻；連結還在；還原相同', async () => {
  const o = await joinEnv(notice, { fn: (it) => (it.units || it.marks ? { id: it.id, text: it.text, fallback: true } : jaGood(it)) });
  const { env, p } = o;
  const mine = sentItems(env).filter((it) => /改善|ノート|議論|^や$/.test(it.text));
  assert.deepEqual(mine.map((it) => (it.units ? 'u' : it.marks ? 'm' : it.text)), ['u', 'm', '改善', 'や', 'ノートページ', 'での議論にご協力ください。']);
  assert.equal(lines(p), ' 譯:改善譯:や譯:ノートページ譯:での議論にご協力ください。');
  await restored(o);
});

const twoJoins = (h) => h('div', { id: 'hc' }, link(h, 'a1', '改善'), 'や', link(h, 'a2', 'ノートページ'), 'での議論。', boxList(h),
  link(h, 'n1', '最初の項目'), ' | ', link(h, 'n2', '次の項目'), h('nav', {}, link(h, 'x', '目次')), h('div', {}, '区切りの段落です'),
  link(h, 'b1', '出典'), 'と', link(h, 'b2', '脚注'), 'を追加。');
const JOIN_A = '前段譯:ノートページ以及譯:改善後段';
const JOIN_B = '前段譯:脚注以及譯:出典後段';
const MID = '譯:最初の項目 | 譯:次の項目';

test('同一個元素裡兩段併起來的、和各自成段的連結列並存 → 兩段都搬、連結列照舊；改其中一段的字只重送那一段；還原相同', async () => {
  const o = await joinEnv(twoJoins);
  const { env, p, kids } = o;
  assert.equal(lines(p), JOIN_A + MID + JOIN_B);
  assert.deepEqual(allSent(env).filter((s) => /項目/.test(s)), ['最初の項目', '次の項目']);
  assert.equal(busy(env), 0);
  const n = sentItems(env).length;
  byId(env, 'a1').childNodes[0].nodeValue = '改良';
  await settle(env);
  assert.equal(lines(p), `改良やノートページでの議論。${MID}${JOIN_B}`, '在路上：這一段是原文原順序，另一段照樣是搬過的譯文');
  await answerJa(env);
  assert.equal(lines(p), JOIN_A.replace('改善', '改良') + MID + JOIN_B);
  assert.equal(sentItems(env).length, n + 1);
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], kids);
  assert.ok(!/[譯前]/.test(p.textContent));
  assert.deepEqual(env.by('web-error'), []);
});

test('搬完、中間和結尾的字被譯文清空之後，網站改了同一個元素裡別的字 → 認得是同一段：不重送、不重搬', async () => {
  const edge = (h) => h('div', { id: 'hc' }, 'と', link(h, 'a1', '改善'), 'や', link(h, 'a2', 'ノートページ'), 'での議論。', boxList(h), '備考の文字です');
  const o = await joinEnv(edge, { fn: (it) => (it.units ? { id: it.id, text: `請看${M(2, '討論頁')}${M(1, '改進')}`, inline: true } : jaGood(it)) });
  const { env, p, kids } = o;
  const shown = lines(p);
  assert.equal(shown, '請看討論頁改進譯:備考の文字です');
  const sent = sentItems(env).length;
  const used = env.by('web-inline').length;
  const spots = [...p.childNodes];
  kids[kids.length - 1].nodeValue = '別の備考です';
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), shown.replace('備考の文字', '別の備考'));
  assert.deepEqual([...p.childNodes], spots);
  assert.deepEqual(allSent(env).slice(sent), ['別の備考です']);
  assert.equal(env.by('web-inline').length, used, '沒有退回、沒有重搬');
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], kids);
  assert.ok(!/[請討進譯]/.test(p.textContent));
});

test('網站把中間的字改長 → 拆回各自成段；改回 1 個字 → 又併成一段；沒有殘留、還原相同', async () => {
  const o = await joinEnv(notice);
  const { env, p, kids } = o;
  kids[2].nodeValue = 'および';
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), ' 譯:改善譯:および譯:ノートページ譯:での議論にご協力ください。');
  kids[2].nodeValue = 'や';
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), ' 前段譯:ノートページ以及譯:改善後段');
  assert.deepEqual(env.by('web-own'), []);
  await restored(o);
});

const JOIN_SITE = {
  刪掉第一個連結: (env, p, kids) => { p.removeChild(kids[1]); return { gone: kids[1] }; },
  把第一個連結換成新的: (env, p, kids) => { const x = link(env.h, 'new', '新しい項目'); p.replaceChild(x, kids[1]); return { gone: kids[1], added: x }; },
  在中間插入一個連結: (env, p, kids) => { const x = link(env.h, 'new', '新しい項目'); p.insertBefore(x, kids[2]); return { added: x }; },
  在最前面插入一個連結: (env, p, kids) => { const x = link(env.h, 'new', '新しい項目'); p.insertBefore(x, p.childNodes[0]); return { added: x }; },
  把順序排回原樣: (env, p, kids) => { for (const c of [...p.childNodes]) if (!kids.includes(c)) p.removeChild(c); for (const c of kids) p.appendChild(c); return {}; },
};
for (const [what, act] of Object.entries(JOIN_SITE)) {
  test(`併成一段搬完之後網站${what} → 重新翻好、沒有留原文；還原後原本的節點照原順序、沒有新建的字`, async () => {
    const { env, p, kids } = await joinEnv(notice);
    const n = sentItems(env).length;
    const { gone, added } = act(env, p, kids);
    await settle(env);
    env.ioFire();
    await answerJa(env);
    for (const t of textsUnder(p)) assert.ok(!/[ぁ-ん]/.test(t) || t.includes('譯:') || t === '', `留著原文：${t}`);
    assert.deepEqual(env.by('web-own'), []);
    const again = sentItems(env).slice(n).filter((it) => it.units || it.marks).map((it) => stripMarks(it.text).replace('新しい項目', '').trim());
    assert.deepEqual(again, gone || added ? [`${gone ? '' : '改善'}やノートページでの議論にご協力ください。`] : [], '重送的字照原文順序、只送一次');
    click(env);
    assert.equal(env.clock.timers.size, 0);
    await settle(env);
    const now = [...p.childNodes];
    assert.deepEqual(now.filter((c) => c !== added), kids.filter((c) => c !== gone));
    if (added) assert.ok(now.includes(added));
    assert.ok(!/[譯前後段以]/.test(p.textContent));
    assert.deepEqual(env.by('web-error'), []);
  });
}

test('網站清空第一個連結、又把中間的字改長 → 舊的那一段丟掉，各自成段翻好；還原後沒有殘留', async () => {
  const { env, p, kids } = await joinEnv(notice);
  kids[1].childNodes[0].nodeValue = '';
  kids[2].nodeValue = 'および';
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), ' 譯:および譯:ノートページ譯:での議論にご協力ください。');
  assert.deepEqual(env.by('web-own'), []);
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], kids);
  assert.equal(lines(p), ' およびノートページでの議論にご協力ください。');
});

test('舊的文字片段橫跨到新併起來的那一段（網站把它的頭搬走、剩 1 個字）→ 舊片段丟掉，新的一段照樣搬好', async () => {
  const { env, p, kids } = await joinEnv((h) => h('div', { id: 'hc' }, link(h, 'a1', '改善'), 'また', h('b', {}, '続き'), 'や', link(h, 'a2', 'ノートページ'), 'での議論。', boxList(h), '備考の文字'));
  p.appendChild(kids[1]);
  p.removeChild(kids[2]);
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.deepEqual(env.by('web-own'), []);
  assert.equal(lines(p), `${JOIN_A}譯:備考の文字譯:また`);
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], [...kids.filter((c) => c !== kids[1] && c !== kids[2]), kids[1]]);
  assert.ok(!/[譯前]/.test(p.textContent));
});

test('併起來的一段：網站把尾巴的字搬到別處、又改了剩下的字 → 剩下的還是同一段、搬走的另外一段，都有翻', async () => {
  const { env, p, kids } = await joinEnv((h) => h('div', { id: 'hc' }, 'と', link(h, 'a1', '改善の案'), 'や', link(h, 'a2', 'ノートページ'), 'での議論。', boxList(h)));
  p.appendChild(kids[4]);
  kids[0].nodeValue = 'も';
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), '前段譯:ノートページ以及譯:改善の案後段譯:での議論。');
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], [...kids.slice(0, 4), kids[5], kids[4]]);
  assert.equal(lines(p), 'も改善の案やノートページでの議論。');
});

test('併起來的一段搬完之後，網站重排同一個元素裡別的區塊 → 不把網站的順序改回去；重新搬好、不重送；還原後只有自己那一段照原順序', async () => {
  const { env, p, kids } = await joinEnv((h) => h('div', { id: 'hc' }, h('div', {}, '一つ目の段落です'), h('div', {}, '二つ目の段落です'),
    link(h, 'a1', '改善'), 'や', link(h, 'a2', 'ノートページ'), 'での議論。', h('div', {}, '三つ目の段落です')));
  const n = env.syncs().length;
  const [x, y, a1, ya, a2, end, z] = kids;
  p.insertBefore(z, x);
  p.appendChild(y);
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), JOIN_A);
  assert.deepEqual(p.childNodes.filter((c) => c.tagName === 'DIV'), [z, x, y]);
  assert.equal(env.syncs().length, n);
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], [z, x, a1, ya, a2, end, y]);
});

test('一段還在路上時網站弄亂另一段的順序，譯文馬上回來 → 兩段都重新搬好；還原後節點照原順序', async () => {
  const { env, p, kids } = await joinEnv(twoJoins);
  byId(env, 'a1').childNodes[0].nodeValue = '改良';
  await settle(env);
  const r = env.live()[0];
  p.appendChild(byId(env, 'b1'));
  reply(r, 200, { items: r.body.items.map(jaGood) });
  await settle(env);
  env.ioFire();
  await answerJa(env);
  assert.equal(lines(p), JOIN_A.replace('改善', '改良') + MID + JOIN_B);
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], kids);
});

const many = Array.from({ length: 35 }, (_, i) => `項目の名前${i + 1}`);
const SAME = {
  導覽列: [(h) => [h('span', {}, link(h, 'a', 'ホーム'), link(h, 'b', 'ニュース'), link(h, 'c', 'お知らせ'))], ['ホーム', 'ニュース', 'お知らせ']],
  頁尾連結列用符號分隔: [(h) => [link(h, 'a', '会社の概要'), ' | ', link(h, 'b', '採用の情報'), ' · ', link(h, 'c', 'お問い合わせ'), ' / ', link(h, 'd', 'サイトの地図'), '・', link(h, 'e', '利用の規約')],
    ['会社の概要', '採用の情報', 'お問い合わせ', 'サイトの地図', '利用の規約']],
  兩個字以上的連接詞: [(h) => [link(h, 'a', '改善の提案'), 'および', link(h, 'b', '会話の頁'), 'での議論です'], ['改善の提案', 'および', '会話の頁', 'での議論です']],
  落單字本來就是譯文語言: [(h) => [link(h, 'a', 'Improve this'), '和', link(h, 'b', 'Talk page'), '都可以'], ['Improve this', 'Talk page'], 'zh'],
  落單字和連結中間隔著換行: [(h) => ['や', h('br', {}), link(h, 'a', 'ホームへ'), h('br', {}), link(h, 'b', 'ニュースへ')], ['ホームへ', 'ニュースへ']],
  落單字和連結中間隔著圖: [(h) => ['や', h('svg', {}), link(h, 'a', 'ホームへ'), h('svg', {}), link(h, 'b', 'ニュースへ')], ['ホームへ', 'ニュースへ']],
  按鈕不併: [(h) => [h('button', {}, '編集する'), 'と', h('button', {}, '保存する')], ['編集する', '保存する']],
  包著好幾個連結的選單不併: [(h) => [h('span', {}, link(h, 'a', 'ホームへ'), link(h, 'b', 'ニュースへ')), 'と', h('span', {}, link(h, 'c', '会社の概要'), link(h, 'd', '採用の情報'))], ['ホームへ', 'ニュースへ', '会社の概要', '採用の情報']],
  字在別的元素裡: [(h) => [link(h, 'a', '改善の提案'), h('sup', {}, 'と'), link(h, 'b', '会話の頁')], ['改善の提案', '会話の頁']],
  併起來超過標記上限: [(h) => many.flatMap((s, i) => [link(h, `a${i}`, s), i === 3 ? 'と' : '、']), many],
};
for (const [what, [kids, want, lang]] of Object.entries(SAME)) {
  test(`維持各自成段：${what}（僅譯文、雙語送出的段落都和改之前相同）`, async () => {
    for (const dual of [false, true]) {
      const env = makeEnv({ gmStore: paired(), page: (h, dom) => { jaPage((k) => k('div', { id: 'hc' }, ...kids(k), boxList(k)))(h, dom); if (lang) dom.html.setAttribute('lang', lang); } });
      const before = pageSnap(env);
      await trigger(env, MODEL('plamo', dual));
      env.ioFire();
      await settle(env);
      await answerJa(env);
      assert.deepEqual(allSent(env).filter((s) => !s.startsWith('出典')).sort(), [...want].sort(), dual ? '雙語' : '僅譯文');
      click(env);
      await settle(env);
      assert.equal(pageSnap(env), before);
    }
  });
}

// ---- 批 4：外包一層的行內元素攤平送、寫回時留在外包層裡（plans/yakuru-web-backlog4.md 批 4）----
const wrapKids = (h) => [' (', h('span', { id: 'ja', title: 'Japanese-language text' }, h('span', { lang: 'ja' }, '祖母昔')), h('link', { rel: 'x', css: { display: 'none' } }), '; ',
  h('a', { id: 'lit', href: '/lit' }, h('abbr', { title: 'literal translation' }, 'lit.')), h('span', { id: 'sp' }, h('span', { typeof: 'mw:Entity' }, '\u00a0')),
  h('span', { id: 'q1' }, "'"), h('span', { id: 'gl' }, "grandmother's old days"), h('span', { id: 'q2' }, "'"), ')'];
const flatPara = (kids = wrapKids, attrs = {}, tag = 'span', around = []) => (h) => h('p', { id: 'p' }, 'The oldest known brand is ', h('span', { id: 'bm' }, h('i', { lang: 'ja-Latn' }, 'Baba Mukashi')),
  ...around, h(tag, { id: 'w', title: 'gloss', ...attrs }, ...kids(h)), '. It was served to the shogun.');
const FLAT_SRC = `The oldest known brand is ${M(1, 'Baba Mukashi')} (${M(2, '祖母昔')}; ${M(3, 'lit.')} '${M(4, "grandmother's old days")}'). It was served to the shogun.`;
const FLAT_OUT = `最早（${M(3, '字面意思')}'${M(4, '祖母的往昔')}'；${M(2, '祖母昔')}）的品牌是${M(1, '婆婆昔日')}。曾獻給將軍。`;
const FLAT_TEXT = "最早（字面意思'祖母的往昔'；祖母昔）的品牌是婆婆昔日。曾獻給將軍。";
const FLAT_IN = "（字面意思'祖母的往昔'；祖母昔）";
const flatAns = (out) => (it) => (it.units ? { id: it.id, text: typeof out === 'function' ? out(it) : out, inline: true } : good(it));
const answerFlat = (env, out = FLAT_OUT) => rounds(env, (r) => reply(r, 200, { items: r.body.items.map(flatAns(out)) }));
const flatEnv = async (build = flatPara(), { model = 'plamo', out, before: prep } = {}) => {
  const env = makeEnv({ gmStore: paired(), page: page(build) });
  const p = byId(env, 'p');
  const w = byId(env, 'w');
  const o = { env, p, w, before: pageSnap(env), kids: [...p.childNodes], inner: [...w.childNodes] };
  if (prep) prep(o);
  await trigger(env, MODEL(model));
  await answerFlat(env, out);
  return o;
};
const flatRestored = async (o) => { await restored(o); assert.deepEqual([...o.w.childNodes], o.inner, '外包層的子節點逐一相同'); };
const whys = (env) => env.by('web-inline').filter((d) => d.why).map((d) => d.why);
const skips = (env) => env.by('web-inline').map((d) => d.skip).filter((s) => s && Object.keys(s).length);
const moved = (now, was) => now.filter((n) => was.includes(n)).some((n, i, list) => i && was.indexOf(list[i - 1]) > was.indexOf(n));

for (const model of ['plamo', 'google']) {
  test(`外包一層（${model}）：括號說明攤平送一次；段落和外包層都照譯文搬、連結還在外包層裡、括號留在外包層裡、沒有英文；還原兩層都逐節點相同；再點不重送`, async () => {
    const o = await flatEnv(undefined, { model });
    const { env, p, w, kids, inner } = o;
    const { id, ...item } = sentItems(env)[0];
    assert.deepEqual(item, { text: FLAT_SRC, units: 4 });
    assert.equal(sentItems(env).length, 1);
    const check = () => {
      assert.equal(p.textContent, FLAT_TEXT);
      assert.equal(w.textContent, FLAT_IN);
      assert.ok(moved([...p.childNodes], kids), '段落元素真的搬過');
      assert.ok(moved([...w.childNodes], inner), '外包層真的搬過');
      const a = byId(env, 'lit');
      assert.deepEqual([a.parentNode, a.getAttribute('href'), a.textContent, inner.includes(a)], [w, '/lit', '字面意思', true]);
      assert.deepEqual([w.parentNode, w.getAttribute('title')], [p, 'gloss']);
      for (const q of ['q1', 'q2']) assert.deepEqual([byId(env, q).parentNode, byId(env, q).textContent], [w, '']);
    };
    check();
    await flatRestored(o);
    click(env);
    await settle(env);
    check();
    assert.equal(sentItems(env).length, 1);
    await flatRestored(o);
    noLeak(env, 'grandmother', '祖母');
  });
}

test('外包一層：只有外包層裡面要搬、只有外面要搬、都不用搬 → 都寫對；還原相同', async () => {
  const IN = `（${M(2, '祖母昔')}；${M(3, '字面')}'${M(4, '往昔')}'）`;
  for (const [out, text] of [
    [`最早的是${M(1, '婆婆')}（'${M(4, '往昔')}'；${M(3, '字面')}${M(2, '祖母昔')}）。獻給將軍。`, "最早的是婆婆（'往昔'；字面祖母昔）。獻給將軍。"],
    [`${IN}最早的是${M(1, '婆婆')}。獻給將軍。`, "（祖母昔；字面'往昔'）最早的是婆婆。獻給將軍。"],
    [`最早的是${M(1, '婆婆')}${IN}。獻給將軍。`, "最早的是婆婆（祖母昔；字面'往昔'）。獻給將軍。"],
  ]) {
    const o = await flatEnv(undefined, { out });
    assert.equal(o.p.textContent, text);
    assert.match(o.w.textContent, /^（.*）$/);
    assert.equal(sentItems(o.env).length, 1);
    await flatRestored(o);
  }
});

test('外包一層：單位在譯文裡不相連（中間夾了外層的單位）→ 退回舊格式，照原順序；還原相同', async () => {
  const o = await flatEnv(undefined, { out: FLAT_OUT.replace(M(1, '婆婆昔日'), '').replace('；', `；${M(1, '婆婆昔日')}`) });
  const { env, p, w, kids, inner } = o;
  assert.deepEqual(whys(env), ['plan']);
  assert.deepEqual(sentItems(env).map((it) => [it.units, it.marks > 1]), [[4, false], [undefined, true]]);
  assert.deepEqual([[...p.childNodes], [...w.childNodes]], [kids, inner]);
  assert.deepEqual(hasEn(env, 'p'), []);
  await flatRestored(o);
});

test('外包一層：只收回原文那一端有的括號引號、最多收同樣多個；其他字寫在外包層外面', async () => {
  const two = (head, tail) => (h) => [head, h('a', { href: '/1', id: 'l1' }, 'first page'), ' and ', h('a', { href: '/2', id: 'l2' }, 'second page'), tail].filter(Boolean);
  for (const [head, tail, out, want] of [
    ['(', ')', `見「（${M(2, '甲')}和${M(3, '乙')}）」${M(1, '婆婆')}。`, '（甲和乙）'],
    ['', '', `見（${M(2, '甲')}和${M(3, '乙')}）${M(1, '婆婆')}。`, '甲和乙'],
    ['“', '”', `見“${M(2, '甲')}和${M(3, '乙')}”（${M(1, '婆婆')}）。`, '“甲和乙”'],
    ['(', ')', `見例如${M(2, '甲')}和${M(3, '乙')}等等）${M(1, '婆婆')}。`, '甲和乙'],
    [', ', '.', `見（${M(2, '甲')}和${M(3, '乙')}）${M(1, '婆婆')}。`, '甲和乙'],
  ]) {
    const o = await flatEnv(flatPara(two(head, tail)), { out });
    assert.equal(o.w.textContent, want, JSON.stringify([head, tail, out]));
    assert.equal(o.p.textContent, out.replace(/⟦\/?\d+⟧/g, ''));
    await flatRestored(o);
  }
});

const L = (h, id, text, attrs = {}) => h('a', { href: `/${id}`, id, ...attrs }, text);
const pair = (h, mid = ' and ') => ['(', L(h, 'l1', 'first page'), mid, L(h, 'l2', 'second page'), ')'];
const NOT_FLAT = {
  前端有字: [(h) => ['see ', ...pair(h).slice(1)]],
  後端有字: [(h) => [...pair(h).slice(0, 4), ' too)']],
  後端有數字: [(h) => [...pair(h).slice(0, 4), ', 1598)']],
  '帶 lang、斜體、兩端有字、只有一個子單位': [(h) => ['one ', L(h, 'l1', 'page'), ' two'], { lang: 'fr' }, 'i'],
  兩端只有標點但只有一個子單位: [(h) => ['(', h('span', { id: 'one' }, L(h, 'l1', 'first page'), ' and ', L(h, 'l2', 'second page')), ')']],
  外包層是連結: [(h) => ['(', h('b', {}, '12'), ' and ', h('b', {}, 'second page'), ')'], { href: '/w' }, 'a'],
  外包層是按鈕角色: [pair, { role: 'button' }],
  有框線: [pair, { css: { borderBottomWidth: '1px', borderBottomStyle: 'solid' } }],
  有背景: [pair, { css: { backgroundColor: 'rgb(255, 255, 0)' } }],
  有內距: [pair, { css: { paddingLeft: '4px' } }],
  有偽元素: [pair, { pseudo: { '::before': '"•"' } }],
  不是一般行內: [pair, { css: { display: 'inline-block' } }],
  裡面有上標: [(h) => ['(', L(h, 'l1', 'first page'), h('sup', {}, L(h, 'n', '[1]')), ' and ', L(h, 'l2', 'second page'), ')']],
  裡面有程式碼: [(h) => ['(', L(h, 'l1', 'first page'), ' and ', L(h, 'l2', 'second page'), h('code', {}, 'run()'), ')']],
  裡面有換行: [(h) => ['(', L(h, 'l1', 'first page'), h('br', {}), L(h, 'l2', 'second page'), ')']],
  裡面有圖: [(h) => ['(', L(h, 'l1', 'first page'), ' and ', h('span', {}, h('img', { src: 'x' }), 'second page'), L(h, 'l2', 'third page'), ')']],
  裡面有不翻的字: [(h) => ['(', L(h, 'l1', 'first page'), h('span', { translate: 'no' }, 'Brand'), L(h, 'l2', 'second page'), ')']],
  '外包兩層（裡面那層也不合格）': [(h) => ['(', h('span', {}, ...pair(h)), ' or ', L(h, 'l3', 'third page'), ')']],
};
for (const [what, [kids, attrs, tag]] of Object.entries(NOT_FLAT)) {
  test(`外包一層：${what} → 照舊 nested、送舊格式`, async () => {
    for (const model of ['plamo', 'google']) {
      const o = await flatEnv(flatPara(kids, attrs, tag), { model });
      assert.deepEqual(skips(o.env), [{ nested: 1 }], model);
      assert.ok(sentItems(o.env).every((it) => !it.units));
      assert.deepEqual([...o.w.childNodes], o.inner);
      await flatRestored(o);
    }
  });
}

const Q = (h, id, text, attrs = {}) => h('span', { id, ...attrs }, text);
const sentText = (inner) => `The oldest known brand is ${M(1, 'Baba Mukashi')}${inner}. It was served to the shogun.`;
const gloss = (h, a = {}) => ['(', L(h, 'l1', 'first page'), '; ', Q(h, 'q1', "'", a), Q(h, 'gl', 'old days'), Q(h, 'q2', "'", a), ')'];
const zi = (s) => s.replace(/[A-Za-z]+/g, '字');
const GLOSS_UNITS = `(${M(2, 'first page')}; ${M(3, "'")}${M(4, 'old days')}${M(5, "'")})`;
const LONG_LINK = 'long link text '.repeat(15).trim();
const QUOTES = {
  '引號加一個太長不能合併的連結（剩一個真單位）': [(h) => [Q(h, 'q1', '“'), L(h, 'l1', LONG_LINK), Q(h, 'q2', '”')], `“${M(2, LONG_LINK)}”`, ['q1', 'q2'], undefined, ['plamo']],
  引號外面再包一層: [(h) => ['(', L(h, 'l1', 'first page'), h('span', { id: 'q1' }, h('i', {}, ' – ')), L(h, 'l2', 'second page'), ')'], `(${M(2, 'first page')} – ${M(3, 'second page')})`, ['q1']],
  '註腳有數字、連結只有標點：仍是單位': [(h) => [L(h, 'l1', 'first page'), Q(h, 'q1', "'"), Q(h, 'n', '[23]'), L(h, 'dot', '…'), Q(h, 'q2', "'")], `${M(2, 'first page')}'${M(3, '[23]')}${M(4, '…')}'`, ['q1', 'q2'], [3, 4]],
  '裡面含連結、按鈕角色的標點：仍是單位': [(h) => [L(h, 'l1', 'first page'), h('span', {}, L(h, 'dot', '…')), Q(h, 'b', '+', { role: 'button' }), L(h, 'l2', 'second page')], `${M(2, 'first page')}${M(3, '…')}${M(4, '+')}${M(5, 'second page')}`, [], [3, 4]],
  '夾在中間的符號': [(h) => [L(h, 'l1', 'first page'), Q(h, 'q1', '+'), L(h, 'l2', 'second page')], `${M(2, 'first page')}+${M(3, 'second page')}`, ['q1']],
  '夾在中間、有 role=checkbox＋tabindex：仍是單位': [(h) => [L(h, 'l1', 'first page'), Q(h, 'q1', '+', { role: 'checkbox', tabindex: '0' }), L(h, 'l2', 'second page')], `${M(2, 'first page')}${M(3, '+')}${M(4, 'second page')}`, [], [3], undefined, 'q1'],
  '夾在中間、只有 tabindex：仍是單位': [(h) => [L(h, 'l1', 'first page'), Q(h, 'q1', '+', { tabindex: '0' }), L(h, 'l2', 'second page')], `${M(2, 'first page')}${M(3, '+')}${M(4, 'second page')}`, [], [3], undefined, 'q1'],
  '夾在中間、role=presentation：當一般文字': [(h) => [L(h, 'l1', 'first page'), Q(h, 'q1', '+', { role: 'presentation' }), L(h, 'l2', 'second page')], `${M(2, 'first page')}+${M(3, 'second page')}`, ['q1']],
  '兩端的符號：仍是單位': [(h) => [Q(h, 'star', '★'), L(h, 'l1', 'first page'), ' and ', L(h, 'l2', 'second page')], `${M(2, '★')}${M(3, 'first page')} and ${M(4, 'second page')}`, [], [2]],
  '引號外側還有字：那一端的引號仍是單位': [(h) => ['(', Q(h, 'q1', "'"), ' see ', L(h, 'l1', 'first page'), ' and ', L(h, 'l2', 'second page'), Q(h, 'q2', "'"), ')'], `(${M(2, "'")} see ${M(3, 'first page')} and ${M(4, 'second page')}')`, ['q2'], [2]],
  '引號有框：仍是單位': [(h) => gloss(h, { css: { paddingLeft: '4px' } }), GLOSS_UNITS, [], [3, 5]],
  '引號有偽元素：仍是單位': [(h) => gloss(h, { pseudo: { '::before': '"x"' } }), GLOSS_UNITS, [], [3, 5]],
};
for (const [what, [kids, want, gone, asIs, models = ['plamo', 'google'], kept]] of Object.entries(QUOTES)) {
  test(`外包一層裡只有標點的元素：${what}`, async () => {
    for (const model of models) {
      const o = await flatEnv(flatPara(kids), { model, out: (it) => zi(it.text) });
      const [{ text, asIs: as }] = sentItems(o.env);
      assert.deepEqual([text, as], [sentText(want), asIs], model);
      assert.equal(sentItems(o.env).length, 1);
      for (const id of gone) assert.deepEqual([byId(o.env, id).parentNode, byId(o.env, id).textContent], [o.w, '']);
      if (kept) assert.deepEqual([byId(o.env, kept).parentNode, byId(o.env, kept).textContent], [o.w, '+']);
      assert.equal(o.w.textContent.replace(/\s+/g, ''), zi(want).replace(/⟦\/?\d+⟧|\s+/g, ''));
      await flatRestored(o);
    }
  });
}

test('外包一層裡只有標點的元素：小元素全是標點、字都在直屬文字裡（沒有真單位）→ 照舊 nested', async () => {
  const o = await flatEnv(flatPara((h) => [Q(h, 'q1', '“'), LONG_LINK, Q(h, 'q2', '”')]));
  assert.deepEqual(skips(o.env), [{ nested: 1 }]);
  assert.ok(sentItems(o.env).every((it) => !it.units));
  await flatRestored(o);
});

test('外包一層：引號跟著譯文換到兩端時，引號和外側的括號一起收回外包層；外層自己的引號不收', async () => {
  const linked = (h) => ['(', L(h, 'l1', 'first page'), '; ', Q(h, 'q1', "'"), L(h, 'l2', 'old days'), Q(h, 'q2', "'"), ')'];
  for (const [kids, out, want] of [
    [linked, `見（'${M(3, '往昔')}'；${M(2, '甲')}）${M(1, '婆婆')}。`, "（'往昔'；甲）"],
    [(h) => ['(', Q(h, 'q1', '“'), L(h, 'l2', 'old days'), Q(h, 'q2', '”'), '; ', L(h, 'l1', 'first page'), ')'], `見（${M(3, '甲')}；“${M(2, '往昔')}”）${M(1, '婆婆')}。`, '（甲；“往昔”）'],
    [linked, `見“（${M(2, '甲')}；'${M(3, '往昔')}'）”${M(1, '婆婆')}。`, "（甲；'往昔'）"],
  ]) {
    const o = await flatEnv(flatPara(kids), { out });
    assert.equal(o.w.textContent, want);
    assert.equal(o.p.textContent, out.replace(/⟦\/?\d+⟧/g, ''));
    await flatRestored(o);
  }
});

const bare = (kids) => (h) => h('p', { id: 'p' }, ...kids(h), h('span', { id: 'w' }));
const nbspEl = (h) => h('span', { id: 'nb' }, h('span', {}, '\u00a0'));
const matchaKids = (h) => ['Pressed bricks (', Q(h, 'zh', '龍鳳團茶', { lang: 'zh' }), ', ', h('a', { id: 'lit', href: '/lit' }, h('abbr', {}, 'lit.')), nbspEl(h),
  Q(h, 'q1', "'"), Q(h, 'gl', 'Dragon and Phoenix Lump Tea'), Q(h, 'q2', "'"), '). The tea was made for ', L(h, 'l1', 'the court'), '.', Q(h, 'n', '[23]')];
const MATCHA_SRC = `Pressed bricks (${M(1, '龍鳳團茶')}, ${M(2, 'lit.')} '${M(3, 'Dragon and Phoenix Lump Tea')}'). The tea was made for ${M(4, 'the court')}.${M(5, '[23]')}`;
const MATCHA_OUT = `為${M(4, '宮廷')}做的茶磚（${M(2, '字面')}'${M(3, '龍鳳茶餅')}'，${M(1, '龍鳳團茶')}）。${M(5, '[23]')}`;
const MATCHA_TEXT = "為宮廷做的茶磚（字面'龍鳳茶餅'，龍鳳團茶）。[23]\u00a0";

for (const model of ['plamo', 'google']) {
  test(`段落直屬的引號元素（${model}）：成對時當一般文字送、寫回在譯文給的位置、原元素清空留著；還原逐節點相同；再點不重送`, async () => {
    const o = await flatEnv(bare(matchaKids), { model, out: MATCHA_OUT });
    const { env, p, kids } = o;
    const { id, ...item } = sentItems(env)[0];
    assert.deepEqual(item, { text: MATCHA_SRC, units: 5, asIs: [5] });
    const check = () => {
      assert.equal(p.textContent, MATCHA_TEXT);
      assert.ok(moved([...p.childNodes], kids), '真的搬過');
      for (const q of ['q1', 'q2']) assert.deepEqual([byId(env, q).parentNode, byId(env, q).textContent, kids.includes(byId(env, q))], [p, '', true]);
      assert.equal(byId(env, 'lit').textContent, '字面');
    };
    check();
    await flatRestored(o);
    click(env);
    await settle(env);
    check();
    assert.equal(sentItems(env).length, 1);
    await flatRestored(o);
  });
}

const END = (h) => [' and ', L(h, 'l2', 'second page'), '.'];
const between = (a, b, attrs) => (h) => ['It means ', Q(h, 'q1', a, attrs), L(h, 'l1', 'first page'), Q(h, 'q2', b, attrs), ...END(h)];
const asUnits = (a, b) => `It means ${M(1, a)}${M(2, 'first page')}${M(3, b)} and ${M(4, 'second page')}.`;
const asText = (a, b) => `It means ${a}${M(1, 'first page')}${b} and ${M(2, 'second page')}.`;
const BARE = {
  ...Object.fromEntries(["''", '""', '“”', '‘’', '「」', '『』'].map(([a, b]) => [`${a}${b}：當一般文字`, [between(a, b), asText(a, b), ['q1', 'q2']]])),
  '引號在段落頭尾、中間只有直屬文字：當一般文字': [(h) => [Q(h, 'q1', '“'), 'See ', L(h, 'l1', 'first page'), ' or ', L(h, 'l2', 'second page'), ' now', Q(h, 'q2', '”')], `“See ${M(1, 'first page')} or ${M(2, 'second page')} now”`, ['q1', 'q2']],
  '兩對、大引號裡夾小引號：當一般文字': [(h) => ['A ', Q(h, 'q1', '"'), 'big ', Q(h, 'q2', "'"), L(h, 'l1', 'first page'), Q(h, 'q3', "'"), Q(h, 'q4', '"'), ' or ', Q(h, 'q5', "'"), 'this', Q(h, 'q6', "'"), ...END(h)],
    `A "big '${M(1, 'first page')}'" or 'this' and ${M(2, 'second page')}.`, ['q1', 'q2', 'q3', 'q4', 'q5', 'q6']],
  '只有一個引號（撇號）：仍是單位': [(h) => ['It means ', L(h, 'l1', 'first page'), Q(h, 'q1', '’'), 's', ...END(h)], `It means ${M(1, 'first page')}${M(2, '’')}s and ${M(3, 'second page')}.`, [], [2]],
  '開合種類不同：仍是單位': [between('“', '」'), asUnits('“', '」'), [], [1, 3]],
  '開合相反：仍是單位': [between('”', '“'), asUnits('”', '“'), [], [1, 3]],
  '兩個引號中間沒有字：仍是單位': [(h) => ['It means ', Q(h, 'q1', "'"), ', ', Q(h, 'q2', "'"), L(h, 'l1', 'first page'), ...END(h)], `It means ${M(1, "'")}, ${M(2, "'")}${M(3, 'first page')} and ${M(4, 'second page')}.`, [], [1, 2]],
  '一個有框就不成對：都仍是單位': [(h) => ['It means ', Q(h, 'q1', "'", { css: { paddingLeft: '4px' } }), L(h, 'l1', 'first page'), Q(h, 'q2', "'"), ...END(h)], asUnits("'", "'"), [], [1, 3]],
  '有偽元素：仍是單位': [between("'", "'", { pseudo: { '::before': '"x"' } }), asUnits("'", "'"), [], [1, 3]],
  '分隔線：仍是單位': [between('|', '|'), asUnits('|', '|'), [], [1, 3]],
  '括號：仍是單位': [between('(', ')'), asUnits('(', ')'), [], [1, 3]],
  '註腳：仍是單位': [between('[23]', '[24]'), asUnits('[23]', '[24]'), [], [1, 3]],
  '連結裡的引號：仍是單位': [(h) => ['It means ', L(h, 'q1', "'"), L(h, 'l1', 'first page'), L(h, 'q2', "'"), ...END(h)], asUnits("'", "'"), [], [1, 3]],
  '引號帶 tabindex：仍是單位': [between("'", "'", { tabindex: '0' }), asUnits("'", "'"), [], [1, 3]],
};
for (const [what, [kids, want, gone, asIs]] of Object.entries(BARE)) {
  test(`段落直屬的標點元素：${what}`, async () => {
    for (const model of ['plamo', 'google']) {
      const o = await flatEnv(bare(kids), { model, out: (it) => zi(it.text) });
      assert.deepEqual(sentItems(o.env).map((it) => [it.text, it.asIs]), [[want, asIs]], model);
      for (const id of ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'].filter((q) => byId(o.env, q))) assert.equal(byId(o.env, id).textContent === '', gone.includes(id), id);
      assert.equal(o.p.textContent.replace(/\s+/g, ''), zi(want).replace(/⟦\/?\d+⟧|\s+/g, ''));
      await flatRestored(o);
    }
  });
}

test('段落直屬的引號元素：沒有別的單位時照舊當單位；Claude 照舊每個引號一個單位', async () => {
  const said = (h) => h('p', { id: 'p' }, 'They said ', Q(h, 'q1', "'"), 'hello there', Q(h, 'q2', "'"), ' to us.');
  for (const [build, model, want] of [
    [said, 'google', `They said ${M(1, "'")}hello there${M(2, "'")} to us.`],
    [bare(between("'", "'")), 'haiku', asUnits("'", "'")],
  ]) {
    const env = makeEnv({ gmStore: paired(), page: page(build) });
    await trigger(env, TRANSLATION({ models: { webpage: model }, meta: { inlineMinUnits: 1 } }));
    assert.deepEqual(sentItems(env).map((it) => it.text), [want]);
  }
});

test('段落直屬的引號元素：外包層外面的引號不收進外包層；引號元素有焦點時不搬', async () => {
  const around = (h) => h('p', { id: 'p' }, 'Known as ', L(h, 'l0', 'the brand'), ' ', Q(h, 'q1', '“'), h('span', { id: 'w' }, ...pair(h)), Q(h, 'q2', '”'), ' here.');
  const o = await flatEnv(around, { out: `“（${M(3, '乙')}和${M(2, '甲')}）”就是${M(1, '牌子')}。` });
  assert.equal(sentItems(o.env)[0].text, `Known as ${M(1, 'the brand')} “(${M(2, 'first page')} and ${M(3, 'second page')})” here.`);
  assert.deepEqual([o.w.textContent, o.p.textContent], ['（乙和甲）', '“（乙和甲）”就是牌子。']);
  await flatRestored(o);
  const env = makeEnv({ gmStore: paired(), page: page(bare(between("'", "'"))) });
  env.dom.document.activeElement = byId(env, 'q1');
  await trigger(env, MODEL('google'));
  assert.deepEqual(skips(env), [{ focus: 1 }]);
});

test('段落直屬的引號元素在句段裡：同一句段成對的當一般文字、跨句段的照舊是單位；其他句段照搬；還原相同', async () => {
  const build = (h) => {
    const p = piecePara(h);
    const more = h('i', {}, ' Zeta ', Q(h, 'q1', "'"), L(h, 'z1', 'Zeta first'), Q(h, 'q2', "'"), ' and ', L(h, 'z2', 'Zeta second'), ' here.',
      ' Eta ', Q(h, 'q3', '“'), L(h, 'e1', 'Eta first'), ' and ', L(h, 'e2', 'Eta second'), ' here.', ' Theta ', L(h, 't1', 'Theta first'), Q(h, 'q4', '”'), ' and ', L(h, 't2', 'Theta second'), ' here.');
    for (const c of [...more.childNodes]) p.appendChild(c);
    p.appendChild(h('span', { id: 'w' }));
    return p;
  };
  const env = makeEnv({ gmStore: paired(), page: page(build) });
  const p = byId(env, 'p');
  const w = byId(env, 'w');
  const o = { env, p, w, before: pageSnap(env), kids: [...p.childNodes], inner: [] };
  await trigger(env, MODEL('plamo'));
  await rounds(env, (r) => reply(r, 200, { items: r.body.items.map((it) => (/Zeta/.test(it.text) && it.units === 2
    ? { id: it.id, inline: true, text: `見${M(2, '乙')}和'${M(1, '甲')}'。` } : pieceServer({ body: { items: [it] } }).items[0])) }));
  assert.equal(env.by('web-piece').length, 1, '前提：切成句段');
  const texts = sentItems(env).map((it) => it.text.trim());
  assert.ok(texts.includes(`Zeta '${M(1, 'Zeta first')}' and ${M(2, 'Zeta second')} here.`), JSON.stringify(texts));
  assert.ok(texts.includes(`Eta ${M(1, '“')}${M(2, 'Eta first')} and ${M(3, 'Eta second')} here.`), JSON.stringify(texts));
  assert.match(p.textContent, /見乙和'甲'。/);
  assert.deepEqual(['q1', 'q2', 'q3', 'q4'].map((q) => byId(env, q).textContent), ['', '', '“', '”']);
  assert.equal(linkIds(p), 'a2 a1 b2 b1 g2 g1 d2 d1');
  assert.equal(busy(env), 0);
  await flatRestored(o);
});

test('對照：同樣的外包層沒有那些條件時會攤平', async () => {
  for (const attrs of [{}, { lang: 'fr', css: { fontStyle: 'italic' } }, { css: { borderBottomWidth: '1px', borderBottomStyle: 'none', backgroundColor: 'rgba(0, 0, 0, 0)' } }]) {
    const o = await flatEnv(flatPara(pair, attrs), { out: `見（${M(3, '乙')}和${M(2, '甲')}）${M(1, '婆婆')}。` });
    assert.equal(o.w.textContent, '（乙和甲）');
    await flatRestored(o);
  }
});

test('外包一層：Claude 照舊——外包層、巢狀空白都不變，送出的是 marks', async () => {
  const nbsp = (h) => h('span', { id: 'nb' }, h('span', {}, '\u00a0'));
  const env = makeEnv({ gmStore: paired(), page: page(flatPara(), (h) => h('p', { id: 'q' }, 'Tea such as ', L(h, 'l1', 'first page'), nbsp(h), L(h, 'l2', 'second page'), ' here.')) });
  await trigger(env, MODEL('haiku'));
  assert.deepEqual(sentItems(env).map(({ id, keep, ...it }) => it), [
    { text: `${M(1, 'The oldest known brand is')} ${M(2, 'Baba Mukashi')} ${M(3, '(')}${M(4, '祖母昔')}${M(5, ';')} ${M(6, 'lit.')} ${M(7, "'")}${M(8, "grandmother's old days")}${M(9, "'")}${M(10, ')')}${M(11, '. It was served to the shogun.')}`, marks: 11 },
    { text: `${M(1, 'Tea such as')} ${M(2, 'first page')} ${M(3, 'second page')} ${M(4, 'here.')}`, marks: 4 },
  ]);
  assert.deepEqual(skips(env), [{ nested: 1, gap: 1 }]);
});

test('巢狀的空白元素（PLaMo、Google）當填充；空白外面或裡面有裝飾、偽元素的照舊 gap；還原相同', async () => {
  const para = (outer, inner) => (h) => h('p', { id: 'p' }, 'Tea such as ', L(h, 'l1', 'first page'), h('span', outer, h('span', inner, '\u00a0')), L(h, 'l2', 'second page'), ' here.', h('span', { id: 'w' }, ''));
  const deco = { css: { textDecorationLine: 'underline' } };
  for (const model of ['plamo', 'google']) {
    for (const [a, b, ok] of [[{}, {}, true], [deco, {}, false], [{}, deco, false], [{}, { pseudo: { '::after': '"x"' } }, false]]) {
      const o = await flatEnv(para(a, b), { model, out: `茶如${M(2, '乙')}${M(1, '甲')}。` });
      assert.deepEqual(skips(o.env), ok ? [] : [{ gap: 1 }]);
      if (ok) assert.equal(o.p.textContent, '茶如乙甲。\u00a0');
      await flatRestored(o);
    }
  }
});

for (const [who, id, node] of [['段落元素', 'p', 'w'], ['外包層', 'w', 'lit']]) {
  test(`外包一層：搬到${who}時丟例外 → 兩個元素都退回原順序、改舊格式；還原相同`, async () => {
    let armed = true;
    let both = null;
    const o = await flatEnv(undefined, { before: ({ env, p, w }) => {
      const host = byId(env, id);
      const real = host.insertBefore.bind(host);
      host.insertBefore = (c, ref) => {
        if (armed && c === byId(env, node)) { armed = false; throw new Error('boom'); }
        return real(c, ref);
      };
      both = [p, w];
    } });
    assert.equal(armed, false, '前提：真的丟過');
    assert.deepEqual(both.map((el) => [...el.childNodes]), [o.kids, o.inner]);
    assert.deepEqual(o.env.by('web-inline').filter((d) => d.abort), [{ abort: 1, err: 'Error' }]);
    assert.deepEqual(hasEn(o.env, 'p'), []);
    await flatRestored(o);
  });
}

const FLAT_SITE = {
  改了外包層裡連結的字: (o) => { byId(o.env, 'lit').childNodes[0].childNodes[0].nodeValue = 'literally'; return {}; },
  拿掉外包層裡的一個元素: (o) => { const x = byId(o.env, 'q1'); o.w.removeChild(x); return { gone: x }; },
  在外包層裡加一個連結: (o) => { const x = o.env.h('a', { href: '/n' }, 'new link'); o.w.insertBefore(x, byId(o.env, 'gl')); return { added: x }; },
  把外包層的順序排回去: (o) => { for (const c of [...o.w.childNodes]) if (!o.inner.includes(c)) o.w.removeChild(c); for (const c of o.inner) o.w.appendChild(c); return {}; },
};
for (const [what, act] of Object.entries(FLAT_SITE)) {
  test(`外包一層：搬完之後網站${what} → 重新翻好；還原後兩層的節點照原順序、沒有新建的字`, async () => {
    const o = await flatEnv();
    const { env, p, w, kids, inner } = o;
    const { gone, added } = act(o);
    const echo = (it) => { let n = 0; return it.text === FLAT_SRC ? FLAT_OUT : it.text.replace(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g, (m, k, x) => (/[a-z]/i.test(x) ? M(k, `譯:${x}`) : m)).replace(/[A-Za-z][A-Za-z ]*(?=⟦|\. It|$)/g, (m) => (n++ ? m : `譯:${m}`)).replace('It was served', '譯:It was served'); };
    await settle(env);
    env.ioFire();
    await answerFlat(env, echo);
    assert.deepEqual(hasEn(env, 'p').filter((t) => !/^\W*$/.test(t)), []);
    assert.deepEqual(env.by('web-own'), []);
    click(env);
    await settle(env);
    assert.deepEqual([...p.childNodes], kids);
    assert.deepEqual([...w.childNodes].filter((c) => c !== added), inner.filter((c) => c !== gone));
    if (added) assert.equal(added.parentNode, w);
    assert.ok(!/[譯（；]/.test(p.textContent));
    assert.deepEqual(env.by('web-error'), []);
  });
}

test('外包一層在句段裡（超過 60 個文字節點）：其他句段照搬，外包層照樣攤平；網站拿掉外包層裡的元素也會重翻；還原相同', async () => {
  const build = (h) => { const p = piecePara(h); for (const c of [' Zeta ', L(h, 'z1', 'Zeta first'), h('span', { id: 'w' }, ...pair(h)), ' ends.']) p.appendChild(typeof c === 'string' ? h('i', {}, c).childNodes[0] : c); return p; };
  const env = makeEnv({ gmStore: paired(), page: page(build) });
  const p = byId(env, 'p');
  const w = byId(env, 'w');
  const o = { env, p, w, before: pageSnap(env), kids: [...p.childNodes], inner: [...w.childNodes] };
  const ans = (rec) => ({ items: rec.body.items.map((it) => {
    if (!it.units || !/first page/.test(it.text)) return pieceServer({ body: { items: [it] } }).items[0];
    const at = (s) => Number(new RegExp(`⟦(\\d+)⟧${s}`).exec(it.text)[1]);
    const [z, a, b] = [at('Zeta first'), at('first page'), at('second page')];
    const rest = [...it.text.matchAll(/⟦(\d+)⟧([\s\S]*?)⟦\/\1⟧/g)].filter((m) => ![z, a, b].includes(Number(m[1]))).map((m) => m[0]).join('');
    return { id: it.id, inline: true, text: `見${rest}（${M(b, '乙')}和${M(a, '甲')}）以及${M(z, '丙')}。` };
  }) });
  await trigger(env, MODEL('plamo'));
  await rounds(env, (r) => reply(r, 200, ans(r)));
  assert.ok(env.by('web-piece').length === 1, '前提：切成句段');
  assert.match(p.textContent, /（乙和甲）以及丙。$/);
  assert.equal(w.textContent, '（乙和甲）');
  assert.equal(linkIds(p), 'a2 a1 b2 b1 g2 g1 d2 d1');
  assert.equal(busy(env), 0);
  await flatRestored(o);
  click(env);
  await settle(env);
  assert.equal(w.textContent, '（乙和甲）');
  w.removeChild(byId(env, 'l1'));
  await settle(env);
  await rounds(env, (r) => reply(r, 200, { items: r.body.items.map(good) }));
  assert.ok(!/[乙甲丙]/.test(p.textContent), '重翻過');
  assert.equal(linkIds(p), 'a2 a1 b2 b1 g2 g1 d2 d1', '其他句段沒受影響');
  click(env);
  await settle(env);
  assert.deepEqual([...p.childNodes], o.kids);
  assert.deepEqual([...w.childNodes], o.inner.filter((c) => c.id !== 'l1'));
});
