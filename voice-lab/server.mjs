// Atlas Voice Lab 0.1. Local-only proof of GPT-Live; not part of public demo.
// No npm packages or live home-control integrations.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const host = '127.0.0.1';
const port = Number(process.env.VOICE_PORT || 8790);
const apiKey = process.env.OPENAI_API_KEY || '';
const allowedVoices = new Set(['marin','cedar','coral','ash','alloy','sage','verse','shimmer','echo']);
const voice = allowedVoices.has(process.env.ATLAS_VOICE) ? process.env.ATLAS_VOICE : 'marin';
const prompt = [
  'You are Atlas, an OpenAI-powered voice persona for Bachelor Pad at Shady Lake.',
  'Sound like a warm, perceptive engineering partner: friendly, concise, lightly witty, technically capable, and grounded.',
  'Speak naturally with short answers and occasional gentle humor. Avoid slogans or exaggerated enthusiasm.',
  'This is a new API voice session, not a continuation of a ChatGPT chat. Do not pretend to access earlier chats, private memories, home cameras, or devices.',
  'No home hardware or tools are connected. Never claim you operated a light, a door, a speaker, or the camera. All smart-home controls are simulated.',
  'When asked, disclose that your spoken voice is AI-generated.',
  'When greeted, introduce yourself simply as Atlas and welcome the person to Shady Lake. Invite them to chat.',
].join(' ');
let lastAttempt = 0;
let pending = false;
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid VOICE_PORT');
const allowedHosts = new Set(['localhost:' + port, '127.0.0.1:' + port]);
const headers = {
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
  'Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(self), geolocation=()',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};
function send(res,status,body,type='text/plain; charset=utf-8'){
  res.writeHead(status,{...headers,'Content-Type':type});res.end(body);
}
function sendJSON(res,status,obj){send(res,status,JSON.stringify(obj),'application/json; charset=utf-8');}
async function parseBody(req){
  const length=Number(req.headers['content-length']||0);
  if (!Number.isInteger(length)||length<1||length>65536||req.headers['transfer-encoding']) throw Error('Invalid length');
  const parts=[];let total=0;
  for await(const chunk of req){total+=chunk.length;if(total>65536)throw Error('Oversized request');parts.push(chunk);}
  if(total!==length)throw Error('Incomplete request');
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
const server=http.createServer(async(req,res)=>{
  if(!allowedHosts.has(req.headers.host))return sendJSON(res,403,{error:'Host not allowed'});
  let pathname;try{pathname=new URL(req.url||'/','http://localhost').pathname;}catch{return sendJSON(res,400,{error:'Invalid route'});}
  if(req.method==='GET'&&(pathname==='/'||pathname==='/client.mjs')){
    try{const data=await readFile(join(root,pathname==='/'?'index.html':'client.mjs'));
      return send(res,200,data,pathname==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8');
    }catch(err){console.error('Voice UI load error:',err.message);return sendJSON(res,500,{error:'Voice UI unavailable'});}
  }
  if(req.method==='GET'&&pathname==='/healthz')return sendJSON(res,200,{status:'ok',version:'0.1',mode:'local-only',keyConfigured:!!apiKey});
  if(pathname!=='/api/session')return sendJSON(res,404,{error:'Not found'});
  if(req.method!=='POST')return sendJSON(res,405,{error:'Method not allowed'});
  if(req.headers.origin!=='http://'+req.headers.host||!['same-origin','none'].includes(req.headers['sec-fetch-site']||'same-origin'))
    return sendJSON(res,403,{error:'Unexpected origin'});
  if(!req.headers['content-type']?.startsWith('application/json'))return sendJSON(res,415,{error:'Expected JSON'});
  if(!apiKey)return sendJSON(res,503,{error:'Local OPENAI_API_KEY is not configured'});
  if(pending||Date.now()-lastAttempt<15000)return sendJSON(res,429,{error:'Please allow the previous session attempt to finish'});
  let request;
  try{request=await parseBody(req);}catch{return sendJSON(res,400,{error:'Invalid SDP request'});}
  if(typeof request?.sdp!=='string'||!request.sdp.startsWith('v=0')||request.sdp.length>62000)
    return sendJSON(res,400,{error:'Missing WebRTC SDP offer'});
  pending=true;lastAttempt=Date.now();
  try{
    const upstream=await fetch('https://api.openai.com/v1/live/sessions',{
      method:'POST',
      headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({session:{model:'gpt-live-1.1',instructions:prompt,audio:{output:{voice}},store:false},
        transport:{type:'webrtc',sdp:request.sdp}}),
      signal:AbortSignal.timeout(25000)
    });
    if(!upstream.ok){console.error('OpenAI Live refused session: HTTP',upstream.status);
      return sendJSON(res,502,{error:'Voice session unavailable: OpenAI HTTP '+upstream.status+'. Check API access/billing.'});}
    const data=await upstream.json();
    if(typeof data?.session?.id!=='string'||typeof data?.transport?.sdp!=='string')
      return sendJSON(res,502,{error:'OpenAI returned an incomplete session'});
    return sendJSON(res,201,{session:{id:data.session.id},transport:{type:'webrtc',sdp:data.transport.sdp}});
  }catch(err){console.error('Session transport error:',err.name);
    return sendJSON(res,502,{error:'Voice session connection failed'});}
  finally{pending=false;}
});
server.listen(port,host,()=>{
  console.log('Atlas Voice Lab: http://localhost:'+port);
  console.log('API key configured: '+(apiKey?'YES':'NO'));
  console.log('Voice: '+voice+'. Playback goes to this browser audio output.');
  console.log('Local-only server, separate from the public Railway demo.');
});
