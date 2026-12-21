const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const os = require('node:os');
const puppeteer = require('F:/AI/LearnSoft/English/School/node_modules/puppeteer-core');
const target = process.argv[2] || pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const widths = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [320, 390, 768, 820, 1024, 1180, 1440];

async function run() {
  const {extraHandbook} = await import('../assets/extra-handbook.js');
  const {extraItems, items, lessonItems, handoutItems, itemById, searchItems} = await import('../assets/data.js');
  assert.equal(extraHandbook.length, 305);
  assert.deepEqual([extraItems.length, lessonItems.length, handoutItems.length], [419, 171, 219]);
  assert.equal(new Set(items.map(i => i.id)).size, items.length);
  const imported = new Map(extraItems.filter(i => i.handbookNumber).map(i => [i.handbookNumber, i]));
  assert.equal(imported.size, 305);
  for (const row of extraHandbook) {
    const i = imported.get(row.number);
    assert.deepEqual([i.title, i.extraGroup, i.handbookMeaning, i.category, i.handbookSource], [row.text, row.group, row.meaning, row.category, row.source || '']);
    if (i.relatedId) assert.ok(itemById[i.relatedId]);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(extraItems, i=>i.category)).map(([k,v])=>[k,v.length])), {xiehouyu:38,idiom:103,colloquial:40,proverb:42,maxim:44,quotation:45,poetry:86,classical:20,fable:1});
  assert.equal(searchItems(extraItems,{category:'idiom',keyword:'胸有成竹'}).length,1);

  const browser = await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    for (const width of widths) {
      const c = await browser.createBrowserContext();
      try {
        const page = await c.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setViewport({width,height:950,isMobile:width<600,hasTouch:width<1200});
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        await page.goto(target,{waitUntil:'domcontentloaded',timeout:60000});
        await page.waitForSelector('[data-scope="extra"]');
        const click = async s => {await page.$eval(s, e=>e.scrollIntoView({block:'center',behavior:'instant'})); await page.click(s);};
        const count = () => page.$$eval('.library-card', xs => xs.length);
        const text = s => page.$eval(s, x => x.textContent.trim());
        const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        await click('[data-scope="extra"]');
        assert.equal(await count(),419);
        assert.equal(await text('#library-heading'),'课外拓展');
        assert.equal(await fits(),true);
        await click('[data-category="maxim"]');
        await click('[data-extra-group="学习、思考与实践"]');
        assert.equal(await count(),17);
        await click('[data-category="xiehouyu"]');
        assert.equal(await count(),38);
        assert.deepEqual(await page.$$eval('.extra-section-heading', els=>els.map(el=>el.textContent)),['褒义','贬义','中性']);
        await click('[data-extra-group="贬义"]');
        assert.equal(await count(),17);
        assert.equal(await page.$eval('[data-extra-group="贬义"]',e=>e.getAttribute('aria-pressed')),'true');
        await click('[data-category="idiom"]');
        assert.equal(await count(),103);
        await click('[data-extra-group="褒义"]');
        await page.locator('#inline-search').fill('胸有成竹');
        assert.equal(await count(),1);
        await click('.library-card h3 a');
        assert.equal(await text('.reader-header h1'),'胸有成竹');
        assert.match(page.url(),/#read\/idiom-extra-0$/);
        assert.match(await text('.handbook-page'),/做事之前已经有成熟的主意/);
        assert.match(await text('.handbook-page'),/他反复练习/);
        await click('.handbook-page [data-fav="idiom-extra-0"]');
        await click('.bottom-nav [data-go="favorites"]');
        assert.match(await text('.favorite-card'),/胸有成竹/);
        await click('.topbar .back-home');
        await click('[data-clear-search]');
        await click('[data-category="quotation"]');
        await click('[data-extra-group="四时风物"]');
        assert.equal(await count(),13);
        if(width>=768 && width<=1180) {
          assert.equal(await page.$eval('#library-list',e=>getComputedStyle(e).gridTemplateColumns.split(/\s+/).length),2);
          assert.equal(await page.$eval('.library-layout',e=>getComputedStyle(e).gridTemplateColumns.split(/\s+/).length),1);
        }
        assert.equal(await fits(),true);
        if(width===820) { await page.evaluate(()=>window.scrollTo(0,0)); await page.screenshot({path:path.join(os.tmpdir(),'guoxue-extra-handbook-820.png')}); }
        await click('.library-card h3 a');
        assert.match(await text('.handbook-source'),/孟浩然《春晓》/);
        assert.match(await text('.reader-meaning-body'),/鸟鸣/);
        assert.equal(await page.$('#reader-audio'),null);
        assert.equal(await fits(),true);
        await click('.handbook-related a');
        assert.equal(await text('.reader-header h1'),'春晓');
        assert.deepEqual(errors,[]);
        console.log(`${width}px passed`);
      } finally { await c.close(); }
    }
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
