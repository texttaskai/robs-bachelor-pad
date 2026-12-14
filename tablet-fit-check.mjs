// Browser-level 0.9.1 Lenovo viewport qualification.
// Uses real Chromium layout, not mocked DOM geometry.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const port=8789;
const srv=spawn(process.execPath,['server.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});
let stderr='';
srv.stderr.on('data',b=>stderr+=b.toString());
let browser;
try{
  await new Promise((resolve,reject)=>{
    let stdout='';
    const timeout=setTimeout(()=>reject(Error('Server startup timed out: '+stderr)),15000);
    srv.stdout.on('data',b=>{
      stdout+=b.toString();
      if(stdout.includes('http://127.0.0.1:'+port)){clearTimeout(timeout);resolve();}
    });
    srv.once('error',e=>{clearTimeout(timeout);reject(e)});
    srv.once('exit',code=>{clearTimeout(timeout);reject(Error('Server exit '+code+' '+stderr))});
  });
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  for(const [width,height] of [[1536,788],[1280,740],[1024,700],[1280,680],[800,600]]){
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:false,hasTouch:true});
    await page.goto('http://127.0.0.1:'+port,{waitUntil:'load'});
    const check=async(tab,selectors)=>{
      if(tab==='exterior')await page.locator('#tab-exterior').click();
      const result=await page.evaluate((selectors)=>{
        const viewport={w:window.innerWidth,h:window.innerHeight};
        const root=document.documentElement,body=document.body;
        const visible=selectors.map(sel=>{
          const el=document.querySelector(sel);
          if(!el)return {sel,error:'MISSING'};
          const rect=el.getBoundingClientRect();
          return {sel,top:+rect.top.toFixed(1),bottom:+rect.bottom.toFixed(1),left:+rect.left.toFixed(1),right:+rect.right.toFixed(1),
            display:getComputedStyle(el).display};
        });
        const content=document.querySelector('.content').getBoundingClientRect();
        const screen=document.querySelector('#'+(document.querySelector('#tab-exterior').getAttribute('aria-selected')==='true'?'exterior':'interior')).getBoundingClientRect();
        return {viewport,rootScroll:root.scrollHeight,bodyScroll:body.scrollHeight,
          contentBottom:content.bottom,screenBottom:screen.bottom,visible};
      },selectors);
      console.log(JSON.stringify({viewport:width+'x'+height,tab,...result}));
      assert.ok(result.rootScroll<=height+2,'Root scroll at '+width+'x'+height+' '+tab);
      assert.ok(result.bodyScroll<=height+2,'Body scroll at '+width+'x'+height+' '+tab);
      assert.ok(result.screenBottom<=result.contentBottom+2,'Screen overflow at '+width+'x'+height+' '+tab);
      for(const box of result.visible){
        assert.ok(!box.error,'Missing '+box.sel);
        assert.ok(box.display!=='none','Hidden '+box.sel);
        assert.ok(box.top>=-1&&box.bottom<=(box.sel==='.footer'?height:result.contentBottom)+1,'Vertically clipped '+box.sel+' at '+width+'x'+height+' '+tab+' '+box.bottom+'/'+result.contentBottom);
        assert.ok(box.left>=-1&&box.right<=width+1,'Horizontally clipped '+box.sel+' at '+width+'x'+height+' '+tab);
      }
    };
    await check('interior',['#door-monitor-title','.interior-keys','#interior-dial','#launch-atlas','#mic-record','#lounge-slide-out','#lounge-slide-in','.footer']);
    await check('exterior',['#exterior-dial','#doorbell','.illustration','#tank-fresh','#tank-gray','#tank-black','#tank-reset','.footer']);
    await page.close();
  }
  console.log('GE Stereo 0.9.1 Chromium Lenovo layout: PASS');
}finally{
  if(browser)await browser.close();
  srv.kill('SIGTERM');
}
