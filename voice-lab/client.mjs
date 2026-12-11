// Local-only Atlas Voice Lab. The browser receives SDP, never an API key.
const start = document.getElementById('start');
const stop = document.getElementById('stop');
const status = document.getElementById('status');
const detail = document.getElementById('detail');
const lamp = document.getElementById('lamp');
const speaker = document.getElementById('speaker');
let peer, channel, microphone, closeTimer;
let ready = false;
let finalized = false;

function setStatus(label, message, live = false) {
  status.textContent = label;
  detail.textContent = message;
  lamp.classList.toggle('live', live);
}
function cleanup() {
  clearTimeout(closeTimer);
  microphone?.getTracks().forEach(track => track.stop());
  microphone = undefined;
  const oldChannel = channel;
  channel = undefined;
  oldChannel?.close();
  peer?.close();
  peer = undefined;
  speaker.srcObject = null;
  ready = false;
  start.disabled = false;
  stop.disabled = true;
}
async function gatherIce(connection) {
  if (connection.iceGatheringState === 'complete') return;
  await new Promise((resolve,reject) => {
    const timer = setTimeout(() => {
      connection.removeEventListener('icegatheringstatechange', update);
      reject(new Error('Microphone connection could not gather network candidates'));
    },10000);
    function update() {
      if(connection.iceGatheringState!=='complete')return;
      clearTimeout(timer);
      connection.removeEventListener('icegatheringstatechange',update);
      resolve();
    }
    connection.addEventListener('icegatheringstatechange',update);
    update();
  });
}
start.addEventListener('click', async () => {
  start.disabled = true;
  finalized = false;
  setStatus('CONNECTING','Requesting microphone permission…');
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Use Chrome or Edge on http://localhost:8790 with microphone permission.');
    }
    const connection = new RTCPeerConnection();
    peer = connection;
    connection.addEventListener('track', event => {
      speaker.srcObject = event.streams?.[0] || new MediaStream([event.track]);
      speaker.play().catch(() => setStatus('AUDIO BLOCKED','Press Play on the audio player to hear Atlas.',true));
    });
    microphone = await navigator.mediaDevices.getUserMedia({ audio: {echoCancellation:true,noiseSuppression:true} });
    for(const track of microphone.getAudioTracks())connection.addTrack(track,microphone);

    // Install event handlers before the SDP offer and the OpenAI session start.
    channel = connection.createDataChannel('oai-events');
    channel.addEventListener('message',event=>{
      let item;try{item=JSON.parse(event.data);}catch{return;}
      if(item.type==='session.started') {
        ready = true;
        stop.disabled = false;
        setStatus('ATLAS ONLINE','Say hello. Atlas is listening and will reply out loud.',true);
      } else if(item.type==='session.closed') {
        finalized = true;
        setStatus('STANDBY','Session ended. Audio and microphone released.');
        cleanup();
      } else if(item.type==='error') {
        setStatus('VOICE ERROR','The voice service returned an error. You can end and restart.',false);
      }
    });
    channel.addEventListener('close',()=>{
      if(!finalized){
        setStatus('DISCONNECTED','Voice transport ended without a final usage report.');
        cleanup();
      }
    });
    connection.addEventListener('connectionstatechange',()=>{
      if(connection.connectionState==='failed') {
        setStatus('CONNECTION FAILED','The voice connection failed. Check the network and try again.');
        cleanup();
      }
    });
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    await gatherIce(connection);
    if(!connection.localDescription?.sdp) throw new Error('Missing WebRTC offer');

    setStatus('CONNECTING','Starting a private GPT-Live voice session…');
    const result = await fetch('/api/session',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sdp:connection.localDescription.sdp})
    });
    if(!result.ok) {
      const error=await result.json().catch(()=>({error:'Could not start the session'}));
      throw new Error(error.error || 'Session rejected');
    }
    const session = await result.json();
    if(!session.transport?.sdp)throw new Error('Missing SDP response');
    await connection.setRemoteDescription({type:'answer',sdp:session.transport.sdp});
    // OpenAI's POST request starts the session; do not send session.start.
  } catch(error) {
    setStatus('NOT CONNECTED',error?.message || 'Unable to connect');
    cleanup();
  }
});
stop.addEventListener('click',()=>{
  if(!ready||!channel||channel.readyState!=='open'){
    cleanup();
    setStatus('STANDBY','Session closed.');
    return;
  }
  stop.disabled=true;
  setStatus('FINISHING','Closing voice session and releasing the microphone…',true);
  channel.send(JSON.stringify({type:'session.close'}));
  closeTimer=setTimeout(()=>{
    setStatus('STANDBY','Voice transport closed; final usage was not confirmed.');
    cleanup();
  },15000);
});
window.addEventListener('pagehide',()=>{microphone?.getTracks().forEach(t=>t.stop());peer?.close();});
