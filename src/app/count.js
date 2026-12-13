// Count actions only. Never send a URL, an identifier or the copied text.
export async function count(event) {
  try {
    if (!['https://openski.dev', 'https://www.openski.dev'].includes(location.origin)) return;
    if (!navigator.onLine || navigator.globalPrivacyControl || ['1', 'yes'].includes(navigator.doNotTrack)) return;
    if (!['home', 'play', 'copy', 'ski', 'board', 'flight', 'speed'].includes(event)) return;
    await fetch('/_counts', {
      method:'POST', body:event, mode:'same-origin', redirect:'error',
      credentials:'omit', referrer:'', referrerPolicy:'same-origin', keepalive:true
    });
  } catch {
    // Counts are optional. Do not retry or interrupt play.
  }
}
