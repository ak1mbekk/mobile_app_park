const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const catalogue=require('../public/demo/catalogue.json');
const facts=require('../public/demo/species-facts.json');
const root=process.argv[2]||'http://127.0.0.1:8170/demo/index.html';
const output=process.argv[3]||path.join(__dirname,'../artifacts/catalog-editorial');

(async()=>{
  assert.deepEqual(Object.keys(facts).sort(),catalogue.map(entry=>entry.slug).sort());
  for(const entry of catalogue){
    assert.ok(facts[entry.slug].description.trim() && facts[entry.slug].diet.trim(),entry.slug);
  }
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXE||'C:/Program Files (x86)/Microsoft/EdgeCore/158.0.4370.33/msedge.exe'});
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  async function validate(screen,width){
    const problems=await page.locator('#'+screen).evaluate(section=>{
      const issues=[];
      if(section.scrollWidth>section.clientWidth+1)issues.push('horizontal overflow');
      for(const el of section.querySelectorAll('button,input,a')){
        if(!el.checkVisibility())continue;
        const r=el.getBoundingClientRect();
        if(r.width<43.9||r.height<43.9)issues.push(`${el.id||el.textContent.trim()}: ${r.width}×${r.height}`);
      }
      return issues;
    });
    assert.deepEqual(problems,[],`${screen}, width=${width}`);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  try{
    for(const theme of ['light','dark'])for(const width of [320,360,375,390,430,768,1024,1440]){
      await page.setViewportSize({width,height:width>=768?960:844});
      await page.goto(root+'#animals');
      await page.evaluate(value=>localStorage.setItem('park-guide-theme',value),theme);
      await page.reload();
      assert.equal(await page.locator('html').evaluate(root=>root.classList.contains('dark')),theme==='dark');
      await page.waitForFunction(total=>document.getElementById('catalog-count').textContent==='В каталоге: '+total, catalogue.length);
      await page.locator('#catalog-list [data-go="species/evropeyskaya-lan"] img').evaluate(image=>image.decode());
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await page.locator('#animalSearch').isVisible(),false);
      await validate('animals',width);
      const cardGeometry=await page.locator('#catalog-list .animalcard').evaluateAll(cards=>cards.map(card=>{
        const photo=card.querySelector('.catalog-card-photo').getBoundingClientRect();
        const title=card.querySelector('.catalog-card-copy b').getBoundingClientRect();
        return {width:photo.width,height:photo.height,captionGap:title.top-photo.bottom,captionInset:title.left-photo.left};
      }));
      assert(cardGeometry.length>1);
      const first=cardGeometry[0];
      for(const {width:photoWidth,height,captionGap,captionInset} of cardGeometry){
        assert(Math.abs(photoWidth-first.width)<.1 && Math.abs(height-first.height)<.1, 'Unequal photo sizes');
        assert(Math.abs(photoWidth*.75-height)<.1, 'Photo frame should be 4:3');
        assert(Math.abs(captionGap-first.captionGap)<.1 && Math.abs(captionInset)<.1, 'Misaligned caption');
      }
      await page.screenshot({path:path.join(output,`catalog-${theme}-${width}.png`)});
      await page.locator('#animals [data-go="species/enot-poloskun"]').click();
      await page.locator('#species.current').waitFor();
      await page.locator('#species-photo img').evaluate(image=>image.decode());
      const description=page.locator('#species-description');
      await description.waitFor();
      assert.equal(await page.locator('#species-name').textContent(),'Енот-полоскун');
      assert.equal(await page.locator('#species-place span').textContent(),'Показать зону');
      assert.equal(await page.locator('#species-ar').getAttribute('href'),'ar-animals.html?selected=raccoon');
      for (const id of ['species-location','species-place','species-ar']) {
        assert.ok(await page.locator('#'+id).isVisible());
        assert.ok(await description.evaluate((element,id)=>element.compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_PRECEDING,id));
      }
      assert.equal(await page.locator('#species').getByRole('link',{name:/на сайте парка/i}).count(),0);
      await validate('species',width);
      await page.screenshot({path:path.join(output,`species-${theme}-${width}.png`)});
      await page.locator('#species .p-back').click();
      await page.locator('#animals.current').waitFor();
      await page.locator('#catalog-search-toggle').click();
      await page.locator('#animalSearch').fill('совсемнет987');
      assert.ok(await page.locator('#animalReset').isVisible());
      await validate('animals',width);
      await page.locator('#animalReset').click();
      assert.equal(await page.locator('#catalog-count').textContent(),'В каталоге: '+catalogue.length);
      assert((await page.locator('#animals .animalcard:visible').count())<catalogue.length);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS catalogue/species: 8 widths × 2 themes, 44px controls, no overflow, real photos, search/reset and return; 32 screenshots');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
