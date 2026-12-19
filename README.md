# Fastest Log Secret Redactor: Mask PII & Keys

[![make.fun bounty](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f.svg)](https://make.fun/c/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![rank](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/lolsjjj/makefun-log-redactor-20261219/rank.svg)](https://make.fun/c/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)
[![reward](https://make.fun/badge/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f/lolsjjj/makefun-log-redactor-20261219/reward.svg)](https://make.fun/c/u-bryanphan-fastest-log-secret-redactor-mask-pii-keys-6f4a7b4f)

Reads the single `/input/<id>.in` log, writes `/output/<id>.out` with API
keys, emails and 16-digit card sequences replaced by `[KEY]`, `[EMAIL]` and
`[CARD]` in that exact order, every other byte unchanged.

## Algorithm

The reference is three regex `replace` calls on the UTF-8 text. Profiling a
1.8 MB synthetic log showed where its time goes: the email pattern alone was
~29 ms of ~45 ms (its local-part `+` backtracks at almost every word), the
card pattern ~5 ms, the key pattern ~1.5 ms. So each pass uses the cheapest
mechanism that preserves the regex semantics exactly:

- **Bytes, not decoded text.** Every pattern names only ASCII characters,
  and every non-ASCII UTF-8 byte is `>= 0x80` — never a pattern character
  and never a `\w` word character. Working on the raw `Buffer` therefore
  matches the decoded-text semantics (including card `\b` next to `é`) and
  round-trips CRLF, emoji and missing final newlines byte-for-byte.
- **Keys, anchored on `_`.** Every key contains `k_`; `Buffer.indexOf`
  (native memchr) finds `_` bytes, the `sk_`/`pk_`/`mfk_` prefix is checked
  backwards, and the body is the maximal `[A-Za-z0-9_-]` run, kept only if
  at least 12 long. Candidates are visited left to right and scanning
  resumes after each match — the regex's leftmost, non-overlapping matches.
- **Emails, anchored on `@`.** The local part is the maximal run of
  `[A-Za-z0-9._%+-]` ending at the `@` (bounded by the previous match). For
  the domain, regex backtracking is equivalent to: take the maximal
  `[A-Za-z0-9.-]` run, choose the latest dot in it that still has two
  letters after it, and extend over the whole letter run (so `a@b.co1`
  becomes `[EMAIL]1` and `a@b.com.x@y.org` becomes `[EMAIL][EMAIL]`). If an
  `@` yields no match, no start inside its local run can either.
- **Cards, regex over latin1.** The card pattern is the one pass where the
  native regex beat hand-written scanners (byte loop, SWAR, exec-candidate
  loops all measured slower), so it stays a regex — unrolled to
  `\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b` — but run on a latin1 view of
  the buffer: one byte per character instead of the UTF-16 string any
  non-ASCII text would otherwise force, and writing latin1 restores the
  original bytes outside matches.

Replacements are assembled with native buffer copies of the untouched gaps;
a pass with no match returns its input untouched.

## Benchmarks

Synthetic ~1.82 MB log (key=value, JSON, payments, near-misses, non-ASCII),
local Node 24, median of repeated runs, in-process:

| approach | time |
| --- | --- |
| naive UTF-8 three-regex reference | ~45 ms |
| latin1 three-regex | ~35 ms |
| this entry (manual key + manual email + latin1 card regex) | ~8.4 ms |

Process-level (startup included, same log): median wall ~181 ms vs ~216 ms
for the naive program; the gap matches the in-process saving.

## Correctness

Fuzzed against the literal three-`replace` reference: 12,000 token-soup
cases and 12,000 character-soup cases over a near-miss alphabet, plus fixed
cases for keys inside words/emails, cards after emails, 15/17-digit runs,
`a@b.co1`, second `@`, CRLF, non-ASCII next to matches, empty input and no
trailing newline — byte-identical in all cases.

## License

MIT
