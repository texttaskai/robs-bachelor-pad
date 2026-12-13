import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { configured, handleVoiceRoute } from './atlas-voice.mjs';

const token = 'ATLAS0' + 'very-long-private-access-code-000000001';
const env = Object.freeze({
  ATLAS_GATEWAY_ENABLED: '1',
  ATLAS_ACCESS_TOKEN: token,
  OPENAI_API_KEY: 'sk-test-placeholder-not-a-real-credential',
});
let counter=0;
function request(path, opts={}) {
  const payload = opts.body === undefined ? null :
    Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(opts.body);
  const req = Readable.from(payload ? [payload] : []);
  req.method = opts.method || 'GET';
  req.headers = {
    host: 'localhost:8787',
    origin: 'http://localhost:8787',
    'x-atlas-access': opts.token === undefined ? token : opts.token,
    ...(opts.headers || {})
  };
  req.socket = { remoteAddress: 'local-voice-test-' + (++counter) };
  const res = {
    status: 0, headers: {}, data: '',
    writeHead(status, headers) { this.status=status;this.headers=headers; },
    end(data) { this.data=data || ''; }
  };
  return {req,res,path};
}
async function call(input, options={}) {
  const handled = await handleVoiceRoute(input.req,input.res,input.path,{env,...options});
  return {handled,status:input.res.status,body:JSON.parse(input.res.data || '{}'),headers:input.res.headers};
}

test('gateway fails closed with no key and provides no API calls', async () => {
  assert.equal(configured({}),false);
  let calls=0;
  const input=request('/api/atlas/transcribe',{method:'POST',body:Buffer.from('audio'),headers:{'content-type':'audio/webm'}});
  const data=await handleVoiceRoute(input.req,input.res,input.path,{
    env:{ATLAS_GATEWAY_ENABLED:'1',ATLAS_ACCESS_TOKEN:token},
    fetchFn:async()=>{calls++;throw Error('must not be used')}
  });
  assert.equal(data,true);
  assert.equal(input.res.status,503);
  assert.equal(calls,0);
});

test('status GET reports readiness only, POST verifies browser origin and code', async()=>{
  const status=await call(request('/api/atlas/status'));
  assert.equal(status.status,200);
  assert.equal(status.body.ready,true);
  assert.equal(status.body.authorized,false);
  const accepted=await call(request('/api/atlas/status',{method:'POST'}));
  assert.equal(accepted.status,200);
  assert.equal(accepted.body.authorized,true);
  assert.ok(!JSON.stringify(accepted.body).includes('sk-test'));
  const wrong=await call(request('/api/atlas/status',{method:'POST',token:'wrong'}));
  assert.equal(wrong.status,200);
  assert.equal(wrong.body.authorized,false);
  const crossOrigin=await call(request('/api/atlas/status',{method:'POST',headers:{origin:'https://evil.example'}}));
  assert.equal(crossOrigin.body.authorized,false);
  const disabled=await call(request('/api/atlas/status',{method:'POST'}),{env:{}});
  assert.equal(disabled.body.ready,false);
});

test('secret gate and origin checking precede transcription',async()=>{
  let calls=0;
  const fake=async()=>{calls++;throw Error('should not call')};
  const wrong=await call(request('/api/atlas/transcribe',{method:'POST',body:'audio',token:'wrong',headers:{'content-type':'audio/webm'}}),{fetchFn:fake});
  assert.equal(wrong.status,401);
  const crossOrigin=await call(request('/api/atlas/transcribe',{method:'POST',body:'audio',headers:{'content-type':'audio/webm',origin:'https://evil.example'}}),{fetchFn:fake});
  assert.equal(crossOrigin.status,401);
  assert.equal(calls,0);
});

test('transcription sends bounded audio via server-side key only',async()=>{
  let upstream;
  const result=await call(request('/api/atlas/transcribe',{method:'POST',body:Buffer.from('fake webm bytes'),headers:{'content-type':'audio/webm;codecs=opus'}}),{
    fetchFn:async(url,opts)=>{
      upstream={url,opts};
      return {ok:true,async json(){return {text:'Atlas, the Donald is sleeping.'}}};
    }
  });
  assert.equal(result.status,200);
  assert.equal(result.body.transcript,'Atlas, the Donald is sleeping.');
  assert.equal(upstream.url,'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(upstream.opts.headers.Authorization,'Bearer '+env.OPENAI_API_KEY);
  assert.equal(upstream.opts.body.get('model'),'gpt-transcribe');
  assert.equal(upstream.opts.body.get('file').type,'audio/webm');
  assert.equal(result.headers['Cache-Control'],'no-store');
  assert.equal(result.headers['Access-Control-Allow-Origin'],undefined);
});

test('response creates short safe Atlas voice text without retained server chat',async()=>{
  let requestData;
  const result=await call(request('/api/atlas/reply',{method:'POST',
    body:JSON.stringify({text:'What is the plan tonight?',history:[{role:'user',content:'Hello'},{role:'assistant',content:'Howdy.'}]}),
    headers:{'content-type':'application/json'}}),{
      fetchFn:async(url,opts)=>{
        assert.equal(url,'https://api.openai.com/v1/responses');
        requestData=JSON.parse(opts.body);
        assert.equal(opts.headers.Authorization,'Bearer '+env.OPENAI_API_KEY);
        return {ok:true,async json(){return {output:[{content:[{type:'output_text',text:'Tonight: one working tablet, one sleepy lizard.'}]}]}}};
      }
    });
  assert.equal(result.status,200);
  assert.match(result.body.answer,/sleepy lizard/);
  assert.equal(requestData.model,'gpt-5.4-mini');
  assert.equal(requestData.store,false);
  assert.equal(requestData.tools,undefined);
  assert.equal(requestData.input.length,3);
  assert.match(requestData.instructions,/No physical home device controls/);
});

test('oversized media is rejected without an upstream call',async()=>{
  let calls=0;
  const result=await call(request('/api/atlas/transcribe',{method:'POST',body:Buffer.alloc(1_500_001,0),headers:{'content-type':'audio/webm'}}),{
    fetchFn:async()=>{calls++;throw Error('should not call')}
  });
  assert.equal(result.status,413);
  assert.equal(result.body.error,'request_too_large');
  assert.equal(calls,0);
});

test('upstream errors do not expose provider details or credentials',async()=>{
  const result=await call(request('/api/atlas/reply',{method:'POST',
    body:JSON.stringify({text:'Hello'}),headers:{'content-type':'application/json'}}),{
      fetchFn:async()=>({ok:false,status:401,async json(){return {detail:'secret thing'}}})
    });
  assert.equal(result.status,502);
  assert.equal(result.body.error,'conversation_unavailable');
  assert.ok(!JSON.stringify(result.body).includes('secret'));
});
