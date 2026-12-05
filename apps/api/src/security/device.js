/**
 * TS7: popis zařízení v seznamu přihlášení („Firefox, Linux“). Jen prohlížeč a systém,
 * celý User-Agent se neukládá (zbytečný údaj navíc, který jde použít k identifikaci).
 * Pořadí je důležité: Edge a Opera se hlásí i jako Chrome, Chrome i jako Safari,
 * Android i jako Linux. iPadOS se hlásí jako macOS a odlišit ho nejde.
 */
const BROWSERS = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\/|\bOpera\b/, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bFirefox\/|\bFxiOS\//, 'Firefox'],
  [/\b(?:Headless)?Chrome\/|\bCriOS\/|\bChromium\//, 'Chrome'],
  // „Safari/“ posílají i prohlížeče z Chromia; Safari sám navíc „Version/“.
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];
const SYSTEMS = [
  [/\biPhone|\biPad|\biPod/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

const match = (table, ua) => table.find(([pattern]) => pattern.test(ua))?.[1] ?? null;

/**
 * @param {string | undefined} userAgent hlavička `User-Agent`
 * @returns {{ browser: string | null, os: string | null }} `null` = nepoznáno
 */
export function describeDevice(userAgent) {
  const ua = String(userAgent ?? '').slice(0, 512);
  return { browser: match(BROWSERS, ua), os: match(SYSTEMS, ua) };
}
