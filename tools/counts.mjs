// Run locally. The report and its token stay out of the website.
export async function report(token) {
  if (!/^[!-~]{32,}$/.test(token || '')) throw Error('Set COUNTS_TOKEN in your environment.');
  const response = await fetch('https://www.openski.dev/_counts', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw Error('Counts unavailable (HTTP ' + response.status + ').');
  const { days } = await response.json();
  if (!Array.isArray(days) || days.length > 90) throw Error('Invalid report.');
  const columns = { home:'Home', play:'Game', copy:'Copies', ski:'Ski', board:'Snowboard',
    flight:'Paraglide', speed:'Speed Flyer' };
  const total = { UTC:'Total' };
  for (const label of Object.values(columns)) total[label] = 0;
  const rows = days.map(day => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day.day)) throw Error('Invalid date.');
    const row = { UTC:day.day };
    for (const [key,label] of Object.entries(columns)) {
      if (!Number.isSafeInteger(day[key]) || day[key] < 0) throw Error('Invalid count.');
      total[label] += row[label] = day[key];
    }
    return row;
  });
  return [...rows, total];
}

if (import.meta.main) {
  try {
    console.table(await report(process.env.COUNTS_TOKEN));
  } catch (error) {
    console.error(error.message.startsWith('Set COUNTS_TOKEN') ? error.message : 'Cannot load counts. Check the deployment and token.');
    process.exitCode = 1;
  }
}
