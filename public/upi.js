import { qr } from './qr.js';

/* Paying back by UPI. NPCI has UPI apps refuse a payment to a person that starts from a link (upi://pay, gpay://…):
   some apps say it is over the bank limit, others that it is a security risk. It is not about the link's
   format, so there is no link that opens a payment here. A QR code is allowed, and so is typing in the UPI ID.
   UPI is rupees only, so callers offer it only on ₹ bills. */
export const VPA = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
const NOTE = 'Bill split';
/* The most UPI apps take from a QR picked from the photos, in paise. Scanning with the camera is not capped by this. */
const PHOTO_MAX = 200000;

/* Only open the app: a link with payment details in it would be refused. Icons are each app's own App Store icon, in icons/. */
const APPS = [
  ['Google Pay', 'gpay://', 'gpay'],
  ['PhonePe', 'phonepe://', 'phonepe'],
  ['super.money', 'super://', 'supermoney'],
  ['BHIM', 'bhim://', 'bhim'],
];
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const pngFile = (bytes) => new File([bytes], 'upi-qr.png', { type: 'image/png' });
/* Tried on phones: on Android only Google Pay takes a shared QR, and an iPhone's share menu has no UPI apps in it. */
const canShareQr = () => /Android/.test(navigator.userAgent) && !!navigator.canShare?.({ files: [pngFile([])] });
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const rupees = (c) => '₹' + (c / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* `pa` is the UPI ID that gets paid, `pn` its owner's name. This is what the QR holds. */
export function link({ pa, pn }, amountCents, base = 'upi://pay', note = NOTE) {
  const q = new URLSearchParams({ pa, pn: pn || pa });
  if (amountCents > 0) q.set('am', (amountCents / 100).toFixed(2));
  q.set('cu', 'INR');
  q.set('tn', note);
  // UPI apps read %20, not the + that URLSearchParams writes for a space, and some don't read %40 for the @.
  return `${base}?${q.toString().replace(/\+/g, '%20').replace(/%40/g, '@')}`;
}

/* A web page with the same QR, for the share text sent in a chat. */
export function pageLink(payee, amountCents) {
  return link(payee, amountCents, new URL('pay.html', location.href).href);
}

/* The QR and the ways to use it. Its buttons are run by `payAct`. */
export function payPanel(to, c, note) {
  const m = qr(link(to, c, undefined, note)), n = m.length + 8;   // 4 squares of white on each side
  const path = m.map((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
  const big = c > PHOTO_MAX, share = !big && canShareQr();
  const save = `<button class="btn ${big || share ? 'ghost' : 'primary'} block" data-act="save-qr">Save QR</button>`;
  const copy = `<button class="btn ${big ? 'primary' : 'ghost'} block" data-act="copy-upi">Copy UPI ID</button>`;
  return `<div class="pay">
    <svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="UPI QR code to pay ${esc(to.pn)}${c ? ` ${rupees(c)}` : ''}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${path}"/></svg>
    ${big ? `<p class="small">Saved QRs only work up to ₹2,000. Copy the UPI ID and pay in your UPI app, or scan this QR from another phone.</p>${copy}${save}`
    : share ? `<button class="btn primary block" data-act="share-qr">Pay with Google Pay</button><p class="small">Choose Google Pay from the list.<br>Using another app? Save the QR, then scan it from your photos.</p>${save}${copy}`
    : `<p class="small">Save the QR, then open your UPI app, tap Scan and choose it from your photos.</p>${save}${copy}`}
    <p class="muted small">To ${esc(to.pa)}${c ? ` · <button class="link" data-act="copy-amt">Copy ${rupees(c)}</button>` : ''}</p>
    ${isIOS() ? `<p class="muted small">Open your UPI app</p><div class="apps">${APPS.map(([name, href, icon]) => `<a class="app" href="${href}" aria-label="Open ${name}" title="Open ${name}"><img src="icons/${icon}.png" alt="" width="44" height="44"></a>`).join('')}</div>` : ''}</div>`;
}

/* Runs a button of `payPanel`; `say` shows a short message. */
export async function payAct(act, to, c, say, note) {
  if (act === 'share-qr') return shareQr(to, c, say, note);
  if (act === 'save-qr') return saveQr(to, c, say, note);
  const [text, done] = act === 'copy-amt' ? [(c / 100).toFixed(2), 'Amount copied'] : [to.pa, 'UPI ID copied'];
  try { await navigator.clipboard.writeText(text); say(done); } catch { say(text); }
}

/* The QR as a picture file, with who and how much under it so it is still clear in the photos.
   Made without waiting, because a phone only opens its share menu straight from a tap. */
function qrFile(to, c, note) {
  const m = qr(link(to, c, undefined, note)), px = Math.floor(960 / (m.length + 8)), W = px * (m.length + 8);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = W + 150;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, cv.height);
  g.fillStyle = '#000';
  m.forEach((row, y) => row.forEach((on, x) => { if (on) g.fillRect((x + 4) * px, (y + 4) * px, px, px); }));
  g.textAlign = 'center';
  g.font = '700 52px system-ui, sans-serif'; g.fillText(`${c ? `${rupees(c)} to ` : ''}${to.pn}`, W / 2, W + 40, W - 60);
  g.font = '400 34px system-ui, sans-serif'; g.fillText(to.pa, W / 2, W + 100, W - 60);
  return pngFile(Uint8Array.from(atob(cv.toDataURL('image/png').split(',')[1]), (ch) => ch.charCodeAt(0)));
}

/* Opens the phone's share menu with the QR, for the payer to pick Google Pay. The UPI ID is copied in the
   same tap, ready to paste if the picture doesn't open the payment. */
async function shareQr(to, c, say, note) {
  const file = qrFile(to, c, note);
  const copied = navigator.clipboard?.writeText(to.pa).then(() => true, () => false);   // not waited for: see qrFile
  let failed = null;
  try { await navigator.share({ files: [file] }); } catch (e) { failed = e.name; }
  if (failed === 'InvalidStateError') return;      // a second tap while the menu is open
  if (failed && failed !== 'AbortError') { say("Couldn't open the list of apps. Tap Save QR instead."); return; }
  const id = await copied ? 'UPI ID copied. ' : '';
  say(`${id}Payment didn't open? Tap Save QR.`);
}

async function saveQr(to, c, say, note) {
  const file = qrFile(to, c, note);
  // An iPhone only puts a picture in Photos through its share sheet. Elsewhere a download lands in the gallery.
  if (isIOS() && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch {} return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  say('QR saved');
}
