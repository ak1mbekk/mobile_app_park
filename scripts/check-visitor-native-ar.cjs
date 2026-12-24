'use strict';
// Integrated test of the packaged guide, real GLB renderer, synthetic native
// matrices and a video-only test stream. Never opens a device's camera.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const root = path.resolve(process.argv[2] || path.join(__dirname,'../public'));
const origin = 'https://localhost';
const pageUrl = origin + '/demo/ar-animals.html';
const labels = {raccoon:'Rest',caracal:'Play',capybara:'Shake'};
const out = process.env.PARK_AR_CHECK_SHOTS;
const shot = async (p,key) => {
  if (!out) return;
  await p.waitForTimeout(300);
  await p.screenshot({path:path.join(out,key+'.png'),omitBackground:key.includes('-placed-')});
};

function installCamera({platform,mode}) {
  window.capture = {mode, grab:0, closed:0, stops:0, starts:0, resets:0, scans:0, target:false, tracking:true, audio:false};
  const state = window.capture;
  // Permit assertions on the composited animal, including shadows.
  const context = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type,opts) {
    return context.call(this,type,type==='webgl2'?{...opts,preserveDrawingBuffer:true}:opts);
  };
  window.silhouette = () => {
    const source = document.querySelector('canvas.floor-canvas');
    if (!source) return -1;
    const dest = document.createElement('canvas');
    dest.width=60;dest.height=100;
    const ctx=dest.getContext('2d');
    ctx.drawImage(source,0,0,60,100);
    const pixels=ctx.getImageData(0,0,60,100).data;
    let visible=0;
    for(let i=3;i<pixels.length;i+=4) if (pixels[i]>80) visible++;
    return visible;
  };
  const plugin = {
    async start({id}) {
      if (!/^[0-9a-f]{32}$/.test(id) || location.hash !== '#camera') throw Error('bad session');
      state.active = id;
      state.starts++;
      if (state.mode === 'deny') throw {code:'DENIED'};
      if (state.mode === 'delay') await new Promise(resolve=>state.finish=resolve);
      return {mode:state.mode === 'manual'?'camera':'tracked'};
    },
    async frame({id}) {
      if (state.active !== id || state.mode === 'stale') throw {code:'STALE'};
      if (state.mode === 'failed'||state.mode === 'stopError'||state.mode === 'stopHang') throw {code:'CAMERA_LOST'};
      state.scans++;
      if (!state.tracking) return {tracking:false};
      const x=state.shift||0;
      const h=1.35,d=1.9,z=Math.hypot(h,d),s=h/z,c=d/z,f=1.75;
      const wall=['wall','opening'].includes(state.cover);
      const depth=state.cover==='opening'?{w:20,h:32,mm:btoa(String.fromCharCode(160,15).repeat(20*32))}:state.cover==='depth'?{w:20,h:32,mm:btoa(String.fromCharCode(144,1).repeat(20*32))}:undefined;
      const floor=state.cover==='edge'?[-.05,-2,2,-2,2,2,-.05,2]:state.cover==='small'?[-.2,-.25,.2,-.25,.2,.25,-.2,.25]:[-2,-2,2,-2,2,2,-2,2];
      return {
        room:{floor,walls:wall?[-3,1,3,1,-1,3]:[],furniture:[[.7,1,1,1.3,1,1.3,1.3,1,1.3]]},depth,
        tracking:true, needsConfirmation:state.confirm,
        projection:state.mode==='badPose'?[]:[f*innerHeight/innerWidth,0,0,0, 0,f,0,0, 0,0,-1.0012,-1, 0,0,-.060036,0],
        view:[1,0,0,0, 0,c,s,0, 0,-s,c,0, -x,0,-z,1],eye:[x,h,d],
        anchor:state.target?[0,0,0]:undefined,
      };
    },
    async reset({id}) {
      if (state.active!==id) throw Error('bad reset');
      state.resets++;
      state.target=false;
    },
    async stop({id}) {
      if(state.mode==='stopHang')return new Promise(()=>{});
      if(state.mode==='stopError')throw Error('bridge unavailable');
      if (id===state.active) {state.stops++;state.active=null;}
    },
  };
  window.Capacitor={getPlatform:()=>platform,Plugins:{ParkAR:plugin}};
  Object.defineProperty(navigator,'xr',{value:undefined});
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async opts=>{
    if (state.active || opts.audio!==false || opts.video.facingMode.ideal!=='environment') throw Error('bad capture');
    state.grab++;
    const canvas=document.createElement('canvas');
    canvas.width=720;canvas.height=1080;
    const ctx=canvas.getContext('2d');
    const stream=canvas.captureStream(12);
    const interval=setInterval(()=>{
      ctx.fillStyle='#849585';ctx.fillRect(0,0,720,350);
      ctx.fillStyle='#bba98b';ctx.fillRect(0,350,720,730);
      ctx.strokeStyle='#a28c71';ctx.lineWidth=3;
      for(let x=-1400;x<2200;x+=180) {
        ctx.beginPath();ctx.moveTo(360+(x-360)*.23,350);ctx.lineTo(x,1080);ctx.stroke();
      }
      for(let y=350;y<1080;y+=50+(y-350)*.23) {
        ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(720,y);ctx.stroke();
      }
    },80);
    const track=stream.getVideoTracks()[0],stop=track.stop.bind(track);
    track.stop=()=>{clearInterval(interval);state.closed++;stop()};
    return stream;
  }}});
}

async function setup(browser,platform,mode) {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    reducedMotion:'reduce',locale:'ru-RU',serviceWorkers:'block',colorScheme:'dark'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('popup',()=>errors.push('Unexpected browser navigation'));
  page.setDefaultTimeout(40000);
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()), filename=path.resolve(root,'.'+url.pathname);
    if(url.origin!==origin || !filename.startsWith(root+path.sep)) {
      errors.push('Unexpected external URL '+url.href);
      return route.abort();
    }
    if(!fs.existsSync(filename))return route.fulfill({status:404,body:''});
    return route.fulfill({path:filename});
  });
  await page.addInitScript(installCamera,{platform,mode});
  const phase=s=>page.waitForSelector('#floor-controls[data-phase="'+s+'"]');
  const status=()=>page.evaluate(()=>({...window.capture, finish:!!window.capture.finish}));
  const finish=async()=>{
    assert.deepEqual(errors,[]);
    await page.close();
  };
  return {page,phase,status,finish};
}
async function checkPlatform(browser,platform){
  const {page,phase,status,finish}=await setup(browser,platform,'tracked');
  try {
    for(const [animal,action] of Object.entries(labels)){
      await page.goto(pageUrl);
      await page.tap('.animal-switch [data-animal='+animal+']');
      await page.waitForSelector('.animal-deck[data-animal='+animal+'][data-state=ready]');
      assert.equal((await status()).starts,0);
      assert.equal(await page.innerText('.animal-open'),'Открыть камеру');
      assert.equal(await page.locator('#camera-browser').count(),0);
      assert.equal(await page.locator('.animal-camera-link p').count(),platform==='android'?1:0);
      assert.ok(await page.locator('.animal-open').evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight+1));
      await shot(page,platform+'-picker-'+animal);
      if (animal === 'raccoon') {
        for (const [width,height] of [[320,568],[568,320],[390,844]]) {
          await page.setViewportSize({width,height});
          await shot(page,platform+'-size-'+width);
          assert.ok(await page.locator('.animal-open').evaluate(b=>{
            const rect=b.getBoundingClientRect();
            return rect.top >= 0 && rect.bottom <= innerHeight+1 && b.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
          }),platform+' '+width+' camera accessibility');
          if (platform==='android') {
            assert.ok(await page.locator('.with-notice p').evaluate(p=>p.getBoundingClientRect().bottom<=innerHeight+1),
              'ARCore notice at '+width+'x'+height);
          }
        }
      }
      await page.tap('.animal-open');
      await phase('search');
      assert.equal((await status()).starts,1);
      assert.ok(await page.isHidden('#floor-actions'));
      assert.ok(await page.isHidden('main.phone'));
      await page.evaluate(()=>Object.assign(window.capture,{target:true,cover:'small'}));
      await phase('tight');
      assert.ok(await page.isHidden('#floor-confirm'));
      await page.evaluate(()=>window.capture.cover='edge');
      if(animal==='capybara'){
        await phase('aim');
        assert.ok(await page.isHidden('#floor-confirm'));
      }
      await page.evaluate(animal=>window.capture.shift=animal==='capybara'?.75:animal==='caracal'?.55:.4,animal);
      await phase('confirm');
      await page.waitForSelector('.floor-outline polygon[points]');
      assert.equal(await page.evaluate(()=>window.silhouette()),0);
      await page.evaluate(()=>Object.assign(window.capture,{confirm:true,cover:'open'}));
      await page.waitForFunction(()=>window.capture.scans>=5);
      await shot(page,platform+'-confirm-'+animal);
      await page.tap('#floor-confirm');
      await phase('placed');
      await page.evaluate(()=>window.capture.confirm=false);
      assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor),'rgba(0, 0, 0, 0)');
      await page.evaluate(()=>window.capture.target=true);
      await phase('placed');
      assert.equal(await page.locator('#floor-actions [aria-pressed=true]').count(),0);
      assert.equal((await status()).grab,0);
      assert.equal(await page.locator('.floor-canvas').count(),1);
      await page.waitForFunction(()=>window.silhouette()>40);
      await shot(page,platform+'-placed-'+animal);
      await page.evaluate(()=>window.capture.cover='wall');
      await page.waitForFunction(()=>window.silhouette()===0);
      await page.evaluate(()=>window.capture.cover='opening');
      await page.waitForFunction(()=>window.silhouette()>40);
      await page.evaluate(()=>window.capture.cover='depth');
      await page.waitForFunction(()=>window.silhouette()===0);
      await page.evaluate(()=>window.capture.cover='open');
      await page.waitForFunction(()=>window.silhouette()>40);
      if (animal==='capybara'){
        await page.evaluate(()=>window.capture.cover='small');
        await page.tap('#floor-actions [data-motion=Walk]');
        await page.waitForFunction(()=>document.querySelector('#floor-status').textContent.includes('Мало места'));
        await page.evaluate(()=>window.capture.cover='open');
        await page.waitForFunction(()=>!document.querySelector('#floor-status').textContent);
      }
      for(const act of ['Walk','Eat',action]) {
        await page.tap('#floor-actions [data-motion='+act+']');
        assert.equal(await page.getAttribute('#floor-actions [aria-pressed=true]','data-motion'),act);
      }
      await page.evaluate(()=>window.capture.tracking=false);
      await phase('lost');
      assert.ok(await page.isHidden('#floor-actions'));
      await page.evaluate(()=>window.capture.tracking=true);
      await phase('placed');
      assert.equal(await page.getAttribute('#floor-actions [aria-pressed=true]','data-motion'),action);
      await page.evaluate(()=>Object.assign(window.capture,{target:false,shift:0}));
      await phase('search');
      assert.ok(await page.isHidden('#floor-actions'));
      await page.evaluate(()=>window.capture.target=true);
      await phase('placed');
      await page.tap('#floor-restart');
      await phase('search');
      assert.equal((await status()).resets,1);
      await page.evaluate(()=>window.capture.target=true);
      await phase('placed');
      await page.evaluate(()=>window.capture.confirm=true);
      await phase('confirm');
      await page.tap('#floor-confirm');
      await phase('placed');
      await page.evaluate(()=>window.capture.confirm=false);
      await page.tap('#floor-facts');
      await page.waitForSelector('#learn');
      assert.equal((await status()).stops,1);
      assert.equal(await page.locator('.floor-canvas').count(),0);
      assert.equal(await page.getAttribute('main.phone','aria-hidden'),null);
      await page.tap('#learn .subnav [data-view=camera]');
      await page.waitForSelector('#camera[data-feed=preview]');
      await page.evaluate(()=>window.capture.mode='manual');
      await page.tap('#camera-toggle');
      await phase('manual');
      assert.ok(await page.isVisible('.floor-video'));
      assert.equal((await status()).grab,1);
      const canvas=page.locator('.floor-canvas');
      assert.ok(await canvas.evaluate(c=>document.elementFromPoint(innerWidth/2,innerHeight/2)===c));
      await page.tap('#floor-actions [data-motion='+action+']');
      await page.tap('#floor-restart');
      assert.equal(await page.locator('#floor-actions [aria-pressed=true]').count(),0);
      await page.tap('#floor-help');
      await shot(page,platform+'-manual-'+animal);
      await page.setViewportSize({width:568,height:320});
      await page.waitForFunction(()=>document.querySelector('.floor-canvas')?.width>document.querySelector('.floor-canvas')?.height);
      await shot(page,platform+'-wide-'+animal);
      await page.tap('#floor-close');
      await page.waitForSelector('#camera[data-feed=preview]');
      assert.equal(await page.locator('.floor-video,.floor-canvas').count(),0);
      assert.equal((await status()).closed,1);
      await page.setViewportSize({width:390,height:844});
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('in-camera')),false);
      console.log(platform,animal,'tracked, wall + depth occlusion, actions, relocalisation, reset, facts, manual, rotation and close OK');
    }
  }finally{await finish()}
}

async function checkFailures(browser) {
  const {page,phase,status,finish}=await setup(browser,'android','deny');
  try{
    await page.goto(pageUrl+'?animal=caracal#camera');
    await page.waitForSelector('#camera[data-feed=preview]');
    assert.match(await page.innerText('#camera-message'),/настройках/);
    assert.equal((await status()).grab,0);
    await page.evaluate(()=>window.capture.mode='delay');
    await page.tap('#camera-toggle');
    await phase('opening');
    await page.tap('#floor-close');
    await page.evaluate(()=>window.capture.finish());
    await page.waitForSelector('#camera[data-feed=preview]');
    assert.equal(await page.locator('.floor-canvas').count(),0);
    await page.evaluate(()=>window.capture.mode='stale');
    await page.tap('#camera-toggle');
    await page.waitForSelector('#camera[data-feed=preview]');
    assert.equal((await status()).grab,0);
    await page.evaluate(()=>Object.assign(window.capture,{mode:'badPose',target:true}));
    await page.tap('#camera-toggle');
    await page.waitForSelector('#camera[data-feed=preview]');
    assert.equal((await status()).grab,0);
    for(const mode of ['stopHang','stopError']){
      await page.evaluate(mode=>window.capture.mode=mode,mode);
      await page.tap('#camera-toggle');
      await page.waitForSelector('#camera[data-feed=preview]');
      assert.equal((await status()).grab,0);
    }
    await page.evaluate(()=>Object.assign(window.capture,{target:false,mode:'failed'}));
    await page.tap('#camera-toggle');
    await phase('manual');
    assert.equal((await status()).grab,1);
    await page.tap('#floor-close');
    await page.waitForSelector('#camera[data-feed=preview]');
    assert.equal((await status()).closed,1);
    await page.evaluate(()=>window.capture.mode='tracked');
    await page.tap('#camera-toggle');
    await phase('search');
    await page.tap('#floor-manual');
    await phase('manual');
    await page.evaluate(()=>document.querySelector('.floor-canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
    await page.waitForSelector('#camera[data-feed=preview]');
    assert.equal((await status()).closed,2);
    await page.tap('#camera-toggle');
    await phase('search');
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal((await status()).active,null);
    assert.equal(await page.locator('.floor-canvas').count(),0);
    console.log('Permission denial, cancellation, stale session, camera failure, manual switch, GL loss and background OK');
  }finally{await finish()}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,headless:true,
    args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  try {
    if(!process.argv[3] || process.argv[3]==='errors') await checkFailures(browser);
    for(const platform of ['android','ios']) {
      if(!process.argv[3] || process.argv[3]===platform) await checkPlatform(browser,platform);
    }
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
