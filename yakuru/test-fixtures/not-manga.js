'use strict';
/*
 測一般圖片時用的假偵測：一律回「不是漫畫」，不啟動 Python（內建漫畫流程見 plans/yakuru-manga-two-stage.md，它自己的測試在 image-manga-builtin.test.js）。
 要整個測試檔都用：require('../image-manga').setMangaForTests(notManga())。
 */
function notManga() {
  const calls = [];
  return {
    calls,
    detector: { available: () => true, detect: async (opts) => { calls.push(opts); return { manga: false, why: 'color', ms: 0 }; } },
    renderer: { available: () => true, render: async () => { throw new Error('一般圖片不該用漫畫畫法'); } },
  };
}

module.exports = { notManga };
