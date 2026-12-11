// No network/API billing in CI. Prove local origin boundaries and the UI start path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=dirname(fileURLToPath(import.meta.url));
const port=18879;
const base='http://127.0.0.1:'+port;
const html=readFileSync(join(root,'index.html'),'utf8');
const script=readFileSync(join(root,'client.mjs'),'utf8');

test('faceplate includes manual start/stop and clear AI-generated voice disclosure',()=>{
  for(const token of ['id="start"','id="stop"','id="speaker"','AI-generated speech','NOT CONNECTED TO PUBLIC SITE']) {
    assert.ok(html.includes(token),'Missing '+token);
  }
  assert.match(script,/new RTCPeerConnection/);
  assert.match(script,/getUserMedia/);
  assert.match(script,/session\.close/);
  execFileSync(process.execPath,['--check',join(root,'client.mjs')]);
  execFileSync(process.execPath,['--check',join(root,'server.mjs')]);
});

test('local voice server fails closed without a key and does not expose secrets',async()=>{
  const child=spawn(process.execPath,[join(root,'server.mjs')],{
    env:{...process.env,VOICE_PORT:String(port),OPENAI_API_KEY:''},
    stdio:['ignore','pipe','pipe']
  });
  let logs='';
  child.stderr.on('data',d=>logs+=d.toString());
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('startup timeout '+logs)),8000);
      child.stdout.on('data',d=>{if(d.toString().includes('Atlas Voice Lab:')){clearTimeout(timer);resolve();}});
      child.on('exit',code=>{clearTimeout(timer);reject(Error('server exited '+code+' '+logs));});
      child.on('error',reject);
    });
    const rootPage=await fetch(base+'/');
    assert.equal(rootPage.status,200);
    assert.match(await rootPage.text(),/ATLAS/);
    assert.equal((await fetch(base+'/client.mjs')).status,200);
    assert.match(rootPage.headers.get('content-security-policy'),/script-src 'self'/);
    assert.equal((await fetch(base+'/private')).status,404);
    const health=await (await fetch(base+'/healthz')).json();
    assert.equal(health.status,'ok');
    assert.equal(health.keyConfigured,false);
    const offer={method:'POST',headers:{'Origin':base,'Content-Type':'application/json'},body:JSON.stringify({sdp:'v=0'})};
    const withoutKey=await fetch(base+'/api/session',offer);
    assert.equal(withoutKey.status,503);
    const otherOrigin=await fetch(base+'/api/session',{...offer,headers:{...offer.headers,Origin:'https://other-site.example'}});
    assert.equal(otherOrigin.status,403);
    assert.equal((await fetch(base+'/api/session')).status,405);
    assert.ok(!logs.includes('sk-'), 'Do not log credentials');
  }finally{child.kill('SIGTERM');}
});
