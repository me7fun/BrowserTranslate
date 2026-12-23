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
