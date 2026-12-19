// Author: lolsjjj — byte-anchored redactor: manual key/email passes on the
// raw Buffer (the email regex's backtracking is the reference's main cost),
// then the card pattern as a regex over a latin1 view. Every pattern names
// only ASCII, and every non-ASCII UTF-8 byte is >= 0x80, so working on bytes
// (and latin1, which maps byte b to U+00b) matches the UTF-8 text semantics
// exactly, including \b, and round-trips all other bytes unchanged.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Character classes for byte values, one table per class the scanners test.
const LETTER = new Uint8Array(256);
const KEY_BODY = new Uint8Array(256);   // [A-Za-z0-9_-]
const LOCAL = new Uint8Array(256);      // [A-Za-z0-9._%+-]
const DOMAIN = new Uint8Array(256);     // [A-Za-z0-9.-]
for (let c = 0; c < 256; c++) {
  const al = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  const dg = c >= 48 && c <= 57;
  if (al) LETTER[c] = 1;
  if (al || dg || c === 95 || c === 45) KEY_BODY[c] = 1;
  if (al || dg || c === 46 || c === 95 || c === 37 || c === 43 || c === 45) LOCAL[c] = 1;
  if (al || dg || c === 46 || c === 45) DOMAIN[c] = 1;
}

// Pass 1: /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g -> [KEY]
// Every match contains "k_"; anchor on '_' bytes (native memchr) and check
// the prefix backwards, then take the maximal body run. Candidates are
// visited in order; after a match scanning resumes right after it, and a
// failed candidate cannot hide an earlier-starting match, so this takes
// exactly the regex's leftmost, non-overlapping matches.
function redactKeys(buf) {
  const n = buf.length;
  let out = null, op = 0, last = 0, from = 1;
  for (;;) {
    const p = buf.indexOf(95, from); // '_'
    if (p < 0) break;
    from = p + 1;
    if (buf[p - 1] !== 107) continue; // need 'k' before '_'
    let start = -1;
    const c = p > 1 ? buf[p - 2] : 0;
    if (c === 115 || c === 112) start = p - 2;                    // sk_ / pk_
    else if (c === 102 && p > 2 && buf[p - 3] === 109) start = p - 3; // mfk_
    if (start < last) continue;
    let j = p + 1;
    while (j < n && KEY_BODY[buf[j]]) j++;
    if (j - p < 13) continue; // fewer than 12 body characters
    if (!out) out = Buffer.allocUnsafe(n);
    out.set(buf.subarray(last, start), op); op += start - last;
    out[op++] = 91; out[op++] = 75; out[op++] = 69; out[op++] = 89; out[op++] = 93; // [KEY]
    last = j;
    from = j + 1;
  }
  if (!out) return buf;
  out.set(buf.subarray(last, n), op); op += n - last;
  return out.subarray(0, op);
}

// Pass 2: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g -> [EMAIL]
// Anchor on '@'. The local part of a match is the maximal run of local
// characters ending at the '@' (bounded by the previous match's end), and
// the domain part is decided by backtracking: the latest dot in the maximal
// domain run that still has two letters after it, extended over the whole
// letter run. If that '@' yields no match, no start inside its local run
// can either (same '@', same domain), so move to the next '@'.
function redactEmails(buf) {
  const n = buf.length;
  let out = null, op = 0, last = 0, from = 0;
  for (;;) {
    const at = buf.indexOf(64, from); // '@'
    if (at < 0) break;
    let s = at;
    while (s > last && LOCAL[buf[s - 1]]) s--;
    if (s === at) { from = at + 1; continue; }
    const d = at + 1;
    let j = d;
    while (j < n && DOMAIN[buf[j]]) j++;
    let end = -1;
    for (let p = j - 1; p > d; p--) {
      if (buf[p] === 46 && p + 2 < j && LETTER[buf[p + 1]] && LETTER[buf[p + 2]]) {
        end = p + 3;
        while (end < j && LETTER[buf[end]]) end++;
        break;
      }
    }
    if (end < 0) { from = at + 1; continue; }
    if (!out) out = Buffer.allocUnsafe(n + ((n / 6) | 0) + 8);
    out.set(buf.subarray(last, s), op); op += s - last;
    out[op++] = 91; out[op++] = 69; out[op++] = 77; out[op++] = 65;
    out[op++] = 73; out[op++] = 76; out[op++] = 93; // [EMAIL]
    last = end;
    from = end;
  }
  if (!out) return buf;
  out.set(buf.subarray(last, n), op); op += n - last;
  return out.subarray(0, op);
}

const name = readdirSync('/input')[0];
const buf = redactEmails(redactKeys(readFileSync('/input/' + name)));
// Pass 3: /\b(?:\d{4}[- ]?){3}\d{4}\b/g -> [CARD], unrolled. The latin1 view
// is one byte per character, so the regex scans half the bytes it would on
// a UTF-16 string holding any non-ASCII, and writing latin1 restores the
// original bytes outside matches.
const text = buf.toString('latin1').replace(/\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g, '[CARD]');
writeFileSync('/output/' + name.slice(0, -3) + '.out', text, 'latin1');
