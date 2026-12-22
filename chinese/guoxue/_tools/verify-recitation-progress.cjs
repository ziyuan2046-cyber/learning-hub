const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const puppeteer = require('F:/AI/LearnSoft/English/School/node_modules/puppeteer-core');
const target = process.argv[2] || pathToFileURL(path.join(__dirname, '../index.html')).href;
const widths = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [320, 390, 820, 1024, 1440];

async function auditData() {
  const {handoutItems,items,lessonItems,extraItems,reciteAliases} = await import('../assets/data.js');
  const {restoreRecitation,completedRecitations,completionDay,currentRecitationTerm,recitationTerm,recitationTermStats} = await import('../assets/recitation-progress.js');
  assert.equal(items.length, new Set(items.map(i=>i.id)).size);
  assert.equal(lessonItems.length,171);
  assert.equal(extraItems.length,453);
  assert.equal(handoutItems.length,219);
  assert.equal(handoutItems.filter(i=>i.optional).length,17);
  assert.ok(handoutItems.every(i => i.excerpt.trim() && i.text === i.excerpt));
  assert.ok(handoutItems.filter(i => i.audioId).length >= 111);
  assert.equal(new Set(handoutItems.map(i=>`${i.grade}${i.volume}`)).size,12);
  for(const item of handoutItems) {
    assert.ok(item.notes.length && item.excerpt && item.range, item.title);
    assert.ok(item.notes.every(([label,text])=>typeof label==='string' && text.trim()), item.title);
    assert.doesNotMatch(item.excerpt, /(?:^|\n)\s*(?:说明|版本提示)[：:]|【原文|【必考知识点】/);
    const firstLine = item.excerpt.split('\n')[0];
    assert.notEqual(firstLine, item.title);
    assert.notEqual(firstLine, item.author);
  }
  assert.equal(handoutItems.find(i=>i.title==='荷花').range.includes('第2、3'),true);
  assert.ok(!handoutItems.some(i=>i.title==='场景歌'));
  assert.ok(handoutItems.find(i=>i.title==='舟夜书所见').notes.some(x=>x[1].includes('jiàn')));
  const state = restoreRecitation(['recite-4b-stars','recite-1a-elements'],{junk:'2026-11-19'},reciteAliases);
  assert.equal(state.completedAt.size,0);
  assert.equal(state.memorized.size,4);
  assert.equal(completedRecitations(handoutItems,state.memorized,state.completedAt).length,4);
  for (const id of ['pack-1-上-poem-0', 'recite-3b-swallow']) state.memorized.add(id);
  state.completedAt.set('recite-1a-elements', '2025-01-01');
  state.completedAt.set('pack-1-上-poem-0', '2026-11-19T00:00:00.000Z');
  state.completedAt.set('recite-3b-swallow', '2026-11-19T00:01:00.000Z');
  const entries=completedRecitations(handoutItems,state.memorized,state.completedAt);
  assert.deepEqual(entries.slice(0,3).map(({item})=>item.title),['燕子','咏鹅','金木水火土']);
  assert.equal(completionDay(entries[2].stamp),'2025-01-01');
  assert.equal(currentRecitationTerm(new Date(2026,7,31)),null);
  assert.deepEqual(currentRecitationTerm(new Date(2026,8,1)),{...recitationTerm(2026,'上'),grade:1});
  assert.deepEqual(currentRecitationTerm(new Date(2027,0,31)),{...recitationTerm(2026,'上'),grade:1});
  assert.equal(currentRecitationTerm(new Date(2027,1,28)).volume,'上');
  const spring = currentRecitationTerm(new Date(2027,2,1));
  assert.deepEqual(spring,{...recitationTerm(2026,'下'),grade:1});
  assert.equal(spring.start,'2027-03-01');
  assert.equal(spring.end,'2027-07-31');
  assert.equal(currentRecitationTerm(new Date(2027,7,31)).volume,'下');
  assert.deepEqual(currentRecitationTerm(new Date(2027,8,1)),{...recitationTerm(2027,'上'),grade:2});
  assert.equal(currentRecitationTerm(new Date(2032,6,31)).grade,6);
  const scenarios = [
    ['start',1,'下','2027-03-01'], ['end',1,'下','2027-07-31'], ['earlier',1,'下','2027-02-28'],
    ['after',1,'下','2027-08-01'], ['undated',1,'下'], ['other-grade',2,'下','2027-03-01'],
    ['other-book',1,'上','2027-03-01'], ['pending',1,'下'], ['optional',1,'下',null,true], ['unmarked-grade',2,'下'], ['unmarked-book',1,'上'],
  ];
  const testItems = scenarios.map(([id,grade,volume,_day,optional])=>({id,grade,volume,optional}));
  const dates = new Map(scenarios.filter(([, , ,day])=>day).map(([id,,,day])=>[id,day]));
  const marked = new Set([...dates.keys(),'undated']);
  assert.deepEqual(recitationTermStats(testItems,marked,dates,spring,new Date(2027,2,1)),{done:1,remaining:1});
  assert.deepEqual(recitationTermStats(testItems,marked,dates,spring,new Date(2027,7,1)),{done:2,remaining:1});

}

async function run() {
  await auditData();
  const {handoutItems} = await import('../assets/data.js');
  const browser = await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe', headless:true});
  try {
    for (const width of widths) {
      const c=await browser.createBrowserContext();
      try {
        const page=await c.newPage(), errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.setViewport({width,height:950,isMobile:width<600,hasTouch:width<1000});
        await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
        await page.evaluateOnNewDocument(() => {
          const RealDate = Date;
          window.Date = class extends RealDate {
            constructor(...args) { super(...(args.length ? args : [2026, 11, 8, 12])); }
            static now() { return new Date().getTime(); }
          };
        });
        await page.goto(target,{waitUntil:'domcontentloaded',timeout:55000});
        await page.waitForSelector('.library-card',{timeout:12000});
        const click = async s=>{await page.$eval(s,e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.click(s);};
        const text=s=>page.$eval(s,e=>e.textContent.trim());
        const count=s=>page.$$eval(s,e=>e.length);
        const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(await count('.library-card'),171);
        assert.deepEqual(await page.$$eval('.bottom-nav button span',els=>els.map(el=>el.textContent)),['首页','背诵榜','历史','收藏']);
        assert.ok(await page.$('#top-search-input'));
        assert.equal(await text('.topbar .back-home'),'学习空间');
        assert.ok(['/learning-hub/','https://ziyuan2046-cyber.github.io/learning-hub/'].includes(await page.$eval('.topbar .back-home',el=>el.getAttribute('href'))));
        await click('[data-scope="recitation"]');
        assert.equal(await count('.library-card'),219);
        assert.equal(await count('.library-card .optional-badge'),17);
        await click('[data-grade="1"]');
        await click('[data-volume="上"]');
        assert.equal(await count('.library-card'),17);
        assert.equal(await text('.library-card h3'),'金木水火土');
        await click('.recitation-filters [data-memorized-filter="done"]');
        assert.equal(await count('.library-card'),0);
        await click('.recitation-filters [data-memorized-filter="todo"]');
        assert.equal(await count('.library-card'),17);
        assert.equal(await overflow(),false);
        await click('.library-card h3 a');
        assert.equal(await text('#lesson-reading-heading'),'背诵原文');
        assert.equal(await text('.topbar .back-home'),'返回首页');
        assert.equal(await page.$eval('.topbar .back-home',el=>el.getAttribute('href')),'#/');
        assert.match(await text('.handout-prose'),/日月照今古/);
        if(width >= 768 && width <= 1180) {
          const ratio=await page.$eval('.reader-layout',el=>{
            const values=getComputedStyle(el).gridTemplateColumns.split(/\s+/).map(parseFloat);
            return values.length===2 ? values[0]/values[1] : 0;
          });
          assert.ok(ratio>1.30 && ratio<1.40, 'Tablet reading columns must fit with a wider original');
        }
        assert.match(await text('.handout-notes.reader-glossary'),/五行/);
        await click('[data-jump-exam]');
        await click('.exam-answer summary');
        assert.ok(await page.$('.exam-answer[open]'));
        await click('[data-recall]');
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.handout-prose')).visibility==='hidden');
        assert.equal(await page.$('.exam-answer[open]'),null);
        await click('[data-recall]');
        await click('[data-memorized]');
        const day=await page.$eval('.completion-date',el=>el.dateTime);
        assert.match(day,/^\d{4}-\d{2}-\d{2}$/);
        const currentPath = new URL(page.url()).pathname;
        await click('.topbar .back-home');
        assert.equal(new URL(page.url()).pathname,currentPath);
        assert.equal(new URL(page.url()).hash,'#/');
        assert.ok(await page.$('.library-page'));
        assert.match(await text('.recitation-progress'),/1 \/ 202/);
        assert.equal(await count('.library-card'),16);
        await click('.recitation-filters [data-memorized-filter="done"]');
        assert.equal(await count('.library-card'),1);
        const progress = '.bottom-nav [data-go="progress"]';
        await click(progress);
        assert.equal(await page.$eval(progress,e=>e.getAttribute('aria-current')),'page');
        assert.equal(await text('.progress-summary dd b'),'1');
        assert.match(await text('[data-progress-grade="1"]'),/一年级 1/);
        assert.equal(await text('.progress-number'),'01');
        assert.ok(await page.$('.progress-emblem svg'));
        assert.equal(await text('.progress-semester dt'),'当前学期已背诵');
        assert.equal(await text('.progress-semester b'),'1');
        assert.deepEqual(await page.$$eval('.progress-summary dt',els=>els.map(el=>el.textContent)),['全部累计背诵','当前学期已背诵','当前学期未背诵']);
        assert.equal(await text('.topbar .back-home'),'返回首页');
        assert.equal(await text('.progress-current-term'),'当前学期：一年级上学期');
        assert.equal(await page.$eval('[data-progress-volume="上"]',e=>e.getAttribute('aria-pressed')),'true');
        const totalRequired = handoutItems.filter(i=>i.grade===1 && i.volume==='上' && !i.optional).length;
        assert.equal(Number(await text('.progress-remaining b')),totalRequired-1);
        assert.equal(await page.$('.progress-summary time'),null);
        assert.doesNotMatch(await text('.progress-summary'),/最近背诵/);
        assert.match(await page.$eval(progress+' path',el=>el.getAttribute('d')),/^M7 4h10/);
        assert.equal(await text('.progress-list time'),day);
        assert.equal(await overflow(),false);
        assert.equal(await page.$('#progress-term'),null);
        const topStats=await page.$$eval('.progress-summary dd b',els=>els.map(e=>e.textContent));
        await click('[data-progress-grade="3"]');
        assert.deepEqual(await page.$$eval('.progress-summary dd b',els=>els.map(e=>e.textContent)),topStats);
        await click('[data-progress-grade="all"]');
        if ([390,820].includes(width)) await page.screenshot({path:path.join(os.tmpdir(),`guoxue-warm-semester-${width}.png`)});
        await page.reload({waitUntil:'domcontentloaded',timeout:55000});
        assert.equal(await text('.progress-list strong'),'金木水火土');
        await click('.progress-list a');
        await click('[data-memorized]');
        assert.equal(await page.$('.completion-date'),null);
        await click(progress);
        assert.equal(await count('.progress-list li'),0);
        assert.equal(await text('.progress-summary dd b'),'0');
        assert.equal(await text('.progress-semester b'),'0');
        assert.equal(Number(await text('.progress-remaining b')),totalRequired);
        if (width === 390) {
          const {handoutItems,items}=await import('../assets/data.js');
          const currentGradeItem=handoutItems.find(i=>i.grade===3 && i.volume==='上');
          await page.evaluate(({currentId}) => {
            localStorage.setItem('guoxue-private-readings-v1',JSON.stringify({'guide-3b-04':'旧导入内容'}));
            localStorage.setItem('guoxue-personal-text-v1:recite-3b-swallow', JSON.stringify('旧手填内容'));
            localStorage.setItem('guoxue-memorized-v1',JSON.stringify([...new Set(['recite-4b-stars','pack-1-上-poem-0','recite-3b-swallow','recite-1a-elements',currentId])]));
            const today=new Date().toISOString().slice(0,10);
            localStorage.setItem('guoxue-completed-days-v1',JSON.stringify({'recite-3b-swallow':'2027-03-01','pack-1-上-poem-0':'2026-11-19T11:00:00.000Z','recite-1a-elements':'2025-12-31',[currentId]:today}));
          },{currentId:currentGradeItem.id});
          await page.reload({waitUntil:'domcontentloaded',timeout:55000});
          assert.equal(await text('.progress-summary dd b'),'7');
          assert.equal(await text('.progress-semester b'),'1');
          assert.equal(Number(await text('.progress-remaining b')),totalRequired-2);
          assert.ok(await page.$$eval('.progress-list strong', els=>els.length>=1));
          const statsBeforeFilter=await page.$$eval('.progress-summary dd b',els=>els.map(e=>e.textContent));
          await click('[data-progress-grade="3"]');
          assert.deepEqual(await page.$$eval('.progress-summary dd b',els=>els.map(e=>e.textContent)),statsBeforeFilter);
          assert.equal(await count('.progress-list li'),1);
          assert.equal(await text('.progress-number'),'01');
          assert.equal(await text('.progress-list strong'),currentGradeItem.title);
          await click('[data-progress-volume="下"]');
          assert.equal(await text('.progress-list strong'),'燕子');
          assert.deepEqual(await page.$$eval('.progress-summary dd b',els=>els.map(e=>e.textContent)),statsBeforeFilter);
          await click('[data-progress-volume="all"]');
          assert.equal(await count('.progress-list li'),2);
          await click('[data-progress-volume="上"]');
          await click('.progress-list a');
          assert.equal(await text('#lesson-reading-heading'),'背诵原文');
          assert.ok((await text('.handout-reading')).includes(currentGradeItem.text.split('\n')[0]));
          for (const item of handoutItems) {
            const actual=await page.evaluate(id=>{
              location.hash='#read/'+encodeURIComponent(id);
              window.dispatchEvent(new Event('hashchange'));
              const original=document.querySelector('.handout-reading');
              const plain=original?.querySelector('.handout-prose');
              return plain?.textContent ?? [...(original?.children || [])].map(row=>row.querySelector('.reader-text-content')?.textContent || '').join('\n');
            },item.id);
            assert.equal(actual,item.text,item.title);
          }
        }
        assert.deepEqual(errors,[]);
        console.log(`${width}px passed`);
      } finally { await c.close(); }
    }
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});



