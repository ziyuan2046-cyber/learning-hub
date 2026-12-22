const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const os = require('node:os');
const puppeteer = require('F:/AI/LearnSoft/English/School/node_modules/puppeteer-core');
const target = process.argv[2] || pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const widths = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [320, 390, 768, 820, 1024, 1180, 1440];

async function run() {
  const {extraHandbook} = await import('../assets/extra-handbook.js');
  const {extraItems, items, lessonItems, handoutItems, itemById, searchItems, extraThemes} = await import('../assets/data.js');
  assert.deepEqual(extraHandbook.map(r=>r.number).sort((a,b)=>a-b), Array.from({length:339},(_,i)=>i+1));
  assert.equal(Object.values(extraThemes).flat().length,22);
  assert.deepEqual([extraItems.length, lessonItems.length, handoutItems.length], [453,171,219]);
  assert.equal(new Set(items.map(i=>i.id)).size,items.length);
  const imported = new Map(extraItems.filter(i=>i.handbookNumber).map(i=>[i.handbookNumber,i]));
  assert.deepEqual([...imported.keys()],extraHandbook.map(r=>r.number));
  for (const row of extraHandbook) {
    const i = imported.get(row.number);
    assert.deepEqual([i.title,i.extraTheme,i.extraTone,i.handbookPinyin,i.handbookMeaning,i.category,i.handbookSource],
      [row.text,row.theme,row.tone||'',row.pinyin,row.meaning,row.category,row.source||'']);
    assert.ok(row.pinyin.match(/[a-z]/) && !row.pinyin.includes('读原文'));
    if (['maxim','quotation'].includes(row.category)) assert.ok(row.source && !row.tone);
    else assert.ok(['褒义','贬义','中性'].includes(row.tone));
    if (i.relatedId) assert.ok(itemById[i.relatedId]);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(extraItems,i=>i.category)).map(([k,v])=>[k,v.length])),
    {xiehouyu:44,idiom:120,colloquial:47,proverb:46,maxim:44,quotation:45,poetry:86,classical:20,fable:1});
  assert.equal(searchItems(extraItems,{category:'idiom',keyword:'胸有成竹'}).length,1);
  assert.equal(searchItems(extraItems,{category:'idiom',extraTheme:'四季与山水',extraTone:'中性'}).length,12);
  assert.equal(searchItems(extraItems,{category:'xiehouyu',keyword:'pang xie guo jie'})[0].id,'handbook-306');
  assert.equal(searchItems(extraItems,{category:'xiehouyu',keyword:'páng xiè guò jiē'})[0].id,'handbook-306');
  assert.ok(itemById['idiom-extra-0'].pinyin);

  const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    for(const width of widths) {
      const context=await browser.createBrowserContext();
      try {
        const page=await context.newPage(), errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.setViewport({width,height:950,isMobile:width<600,hasTouch:width<1200});
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        await page.goto(target,{waitUntil:'domcontentloaded',timeout:60000});
        await page.waitForSelector('[data-scope="extra"]');
        const click=async s=>{await page.$eval(s,e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.click(s);};
        const count=()=>page.$$eval('.library-card',xs=>xs.length);
        const text=s=>page.$eval(s,e=>e.textContent.trim());
        const selected=s=>page.$eval(s,e=>e.getAttribute('aria-pressed'));
        const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
        const cardStyle = () => page.evaluate(() => ['.library-card h3', '.library-card .library-excerpt'].map(selector => {
          const cs = getComputedStyle(document.querySelector(selector));
          return [cs.fontFamily, cs.fontSize, cs.lineHeight, cs.color];
        }));
        const textbookStyle = await cardStyle();
        const textbookLayout = await page.$eval('.library-layout',el=>getComputedStyle(el).gridTemplateColumns);
        await click('[data-scope="extra"]');
        assert.equal(await count(),453);
        assert.equal(await page.$('#filters-panel, [data-video-only]'),null);
        assert.ok(await page.$$eval('.hub-main b,.extra-section-heading',els=>els.every(el=>[...el.textContent.trim()].length<=4)));
        assert.deepEqual(await cardStyle(),textbookStyle);
        assert.equal(await page.$eval('.library-layout',el=>getComputedStyle(el).gridTemplateColumns),textbookLayout);
        assert.equal(await text('#library-heading'),'课外拓展');
        assert.equal(await page.$$('.extra-theme-heading').then(x=>x.length),22);
        assert.equal(await fits(),true);
        await click('[data-category="xiehouyu"]');
        assert.equal(await count(),44);
        assert.deepEqual(await page.$$eval('.extra-theme-heading',els=>els.map(el=>el.textContent)),['动物生活','物件场景','谐音典故']);
        await click('[data-extra-theme="动物与生活场景"]');
        assert.equal(await count(),16);
        await click('[data-extra-tone="贬义"]');
        assert.equal(await count(),9);
        assert.equal(await selected('[data-extra-theme="动物与生活场景"]'),'true');
        assert.equal(await selected('[data-extra-tone="贬义"]'),'true');
        await page.locator('#inline-search').fill('pang xie guo jie');
        assert.equal(await count(),1);
        assert.match(await text('.library-card .extra-pinyin'),/páng xiè guò jiē/);
        await click('.library-card h3 a');
        assert.equal(await text('.reader-header h1'),'螃蟹过街——横行霸道');
        assert.match(await text('.reader-header .extra-pinyin'),/páng xiè guò jiē/);
        assert.equal(await text('.reader-header .extra-tone-tag'),'贬义');
        assert.equal(await fits(),true);
        await click('.topbar .back-home');
        await click('[data-clear-search]');
        await click('[data-category="idiom"]');
        assert.equal(await count(),120);
        assert.equal(await selected('[data-extra-theme="all"]'),'true');
        assert.equal(await selected('[data-extra-tone="all"]'),'true');
        await click('[data-extra-theme="四季与山水"]');
        await click('[data-extra-tone="中性"]');
        assert.equal(await count(),12);
        assert.equal(await fits(),true);
        if(width>=768&&width<=1180) {
          assert.equal(await page.$eval('#library-list',e=>getComputedStyle(e).gridTemplateColumns.split(/\s+/).length),2);
        }
        if(width===820) {
          await page.evaluate(()=>window.scrollTo(0,0));
          await page.screenshot({path:path.join(os.tmpdir(),'guoxue-339-tablet.png')});
        }
        await page.locator('#inline-search').fill('胸有成竹');
        assert.equal(await count(),0);
        await click('[data-reset-filters]');
        assert.equal(await count(),453);
        await page.locator('#inline-search').fill('胸有成竹');
        await click('.library-card h3 a');
        assert.match(page.url(),/#read\/idiom-extra-0$/);
        assert.match(await text('.handbook-page'),/做事之前已经有成熟的主意/);
        assert.match(await text('.handbook-page'),/他反复练习/);
        assert.equal(await text('#handbook-original-speak'),'读原文');
        assert.equal(await text('.handbook-original-text'),'胸有成竹');
        await page.evaluate(() => {
          window.__spoken = [];
          Object.defineProperty(window, 'speechSynthesis', {configurable:true, value:{getVoices:()=>[], speak:u=>window.__spoken.push(u.text), cancel:()=>window.__spoken.push('cancel')}});
        });
        await click('#handbook-original-speak');
        assert.match(await text('#handbook-original-speak'),/停止朗读/);
        assert.deepEqual(await page.evaluate(()=>window.__spoken),['cancel','胸有成竹']);
        await click('#handbook-original-speak');
        assert.deepEqual(await page.evaluate(()=>window.__spoken),['cancel','胸有成竹','cancel']);
        await click('.handbook-page [data-fav="idiom-extra-0"]');
        await click('.bottom-nav [data-go="favorites"]');
        assert.match(await text('.favorite-card'),/胸有成竹/);
        await click('.topbar .back-home');
        await click('[data-clear-search]');
        await click('[data-category="quotation"]');
        await click('[data-extra-theme="四时风物"]');
        assert.equal(await count(),13);
        assert.equal(await page.$('[data-extra-tone]'),null);
        await click('.library-card h3 a');
        assert.match(await text('.handbook-source'),/孟浩然《春晓》/);
        assert.match(await text('.reader-meaning-body'),/鸟鸣/);
        assert.equal(await page.$('.extra-tone-tag'),null);
        assert.equal(await fits(),true);
        await click('.handbook-related a');
        assert.equal(await text('.reader-header h1'),'春晓');
        await click('.topbar .back-home');
        await page.locator('#top-search-input').fill('pang xie guo jie');
        await click('.top-search-button');
        await click('[data-scope="extra"]');
        assert.equal(await count(),1);
        assert.equal(await text('.library-card h3'),'螃蟹过街——横行霸道');
        assert.equal(await fits(),true);
        assert.deepEqual(errors,[]);
        console.log(`${width}px passed`);
      } finally {await context.close();}
    }
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
