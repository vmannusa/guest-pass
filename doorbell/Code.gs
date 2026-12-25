// Guest Pass doorbell: the app and the guest page call this, and it starts the robot on GitHub.
// Script property GITHUB_TOKEN: fine-grained token for only the guest-pass repo, Actions read and write.
const RUN = 'https://api.github.com/repos/vmannusa/guest-pass/actions/workflows/register.yml';

function doPost(e) {
  const m = /^(h|g):[0-9a-f]{32}$/.exec(String(e && e.postData && e.postData.contents));
  if (!m) return say('bad request');
  const cache = CacheService.getScriptCache(), slot = 'n' + Math.floor(Date.now() / 36e5);
  const lock = LockService.getScriptLock(); lock.waitLock(8000);
  const n = Number(cache.get(slot) || 0) + 1; cache.put(slot, String(n), 3700); lock.releaseLock();
  if (n > 40) return say('busy');
  const r = github(RUN + '/dispatches', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ ref: 'main', inputs: { what: m[0] } }) });
  return say(r.getResponseCode() < 300 ? 'ok' : 'github ' + r.getResponseCode());
}
function doGet() { return say('Guest Pass doorbell is on'); }

// Run this once by hand: it asks for permission and checks the token.
function checkSetup() {
  const code = github(RUN, {}).getResponseCode();
  Logger.log(code === 200 ? 'All good. Now deploy.' : 'GitHub answered ' + code + '. Check the GITHUB_TOKEN property.');
}
function github(url, opt) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  return UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } }, opt));
}
function say(t) { return ContentService.createTextOutput(t); }
