// Optional LAN -> Railway telemetry bridge for Levoit devices surfaced by Home Assistant / VeSync.
// Run this on the trusted home laptop. No device or Home Assistant port is exposed to the internet.
// Never copy HA tokens, Railway bridge tokens, or household URLs into Git.
const haBase = process.env.HA_URL;
const haToken = process.env.HA_ACCESS_TOKEN;
const fanEntity = process.env.HA_PURIFIER_FAN_ENTITY;
const pmEntity = process.env.HA_PM25_ENTITY;
const aqiEntity = process.env.HA_AQI_ENTITY;
const filterEntity = process.env.HA_FILTER_ENTITY;
const railwayUrl = process.env.SL_WALL_BASE_URL;
const bridgeToken = process.env.PURIFIER_BRIDGE_TOKEN;

if (!haBase || !haToken || !fanEntity || !railwayUrl || !bridgeToken) {
  console.error('Missing HA_URL, HA_ACCESS_TOKEN, HA_PURIFIER_FAN_ENTITY, SL_WALL_BASE_URL or PURIFIER_BRIDGE_TOKEN.');
  process.exit(1);
}

const url = new URL(haBase);
if (url.protocol !== 'http:' && url.protocol !== 'https:') throw Error('Invalid Home Assistant URL');
const publish = new URL(railwayUrl);
if (publish.protocol !== 'https:') throw Error('Railway address must use HTTPS');

async function readEntity(name) {
  if (!name) return null;
  const endpoint = new URL('/api/states/' + encodeURIComponent(name), url);
  const response = await fetch(endpoint, {
    headers: { Authorization: 'Bearer ' + haToken },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw Error('Home Assistant entity unavailable: ' + name);
  return response.json();
}

function numberOrNull(value, low, high) {
  if (value === '' || value === null || value === undefined || value === 'unknown' || value === 'unavailable') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= low && n <= high ? n : null;
}

let running = false;
async function sendReading() {
  if (running) return;
  running = true;
  try {
    const [fan, pm, aqi, filter] = await Promise.all([
      readEntity(fanEntity), readEntity(pmEntity), readEntity(aqiEntity), readEntity(filterEntity)
    ]);
    const power = fan.state === 'on' ? true : fan.state === 'off' ? false : null;
    const attributes = fan.attributes || {};
    const pm25 = numberOrNull(pm ? pm.state : attributes.pm25, 0, 1000);
    const aqiValue = numberOrNull(aqi ? aqi.state : attributes.aqi, 0, 500);
    const filterPercent = numberOrNull(filter ? filter.state : attributes.filter_life, 0, 100);
    const modeCandidate = String(attributes.preset_mode || attributes.mode || '').slice(0, 40);
    const fanCandidate = attributes.percentage === undefined
      ? String(attributes.speed || '').slice(0, 40)
      : String(attributes.percentage) + '%';

    const data = {
      power, pm25, aqi: aqiValue, filterPercent,
      mode: /^[\w .-]{1,40}$/.test(modeCandidate) ? modeCandidate : null,
      fan: /^[\w .%-]{1,40}$/.test(fanCandidate) ? fanCandidate : null
    };
    const endpoint = new URL('/api/bridge/purifier', publish);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + bridgeToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Error('Private dashboard bridge rejected update: HTTP ' + response.status);
    console.log(new Date().toISOString() + ' Purifier status delivered; unavailable sensor fields remain unknown.');
  } catch (error) {
    // Never log credentials, private headers, fetched entity content, or bearer tokens.
    console.error(new Date().toISOString() + ' Purifier bridge unavailable: ' + error.message);
  } finally {
    running = false;
  }
}

await sendReading();
setInterval(sendReading, 60000);
