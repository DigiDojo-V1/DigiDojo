"""Text normalisation for WER (English) and CER (Hindi). Stdlib only.

The goal is to score what was *said*, not how Whisper chose to spell it, so both sides go
through the same normaliser:

- English: lowercase, curly quotes and apostrophes dropped, punctuation dropped, digits
  spelled out ("5,000" -> "five thousand", "₹5,000" -> "five thousand rupee").
- Hindi: NFC, nukta removed (ज़ = ज, फ़ = फ: Whisper is inconsistent about it), chandrabindu
  folded into anusvara (पाँच = पांच), danda and punctuation dropped, the few numerals our
  lines use spelled out.
"""

import re
import unicodedata

_ONES = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
    "fifteen sixteen seventeen eighteen nineteen"
).split()
_TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def int_to_words(n: int) -> str:
    if n < 20:
        return _ONES[n]
    if n < 100:
        return _TENS[n // 10] + ("" if n % 10 == 0 else " " + _ONES[n % 10])
    if n < 1000:
        rest = n % 100
        return _ONES[n // 100] + " hundred" + ("" if rest == 0 else " " + int_to_words(rest))
    if n < 1_000_000:
        rest = n % 1000
        return int_to_words(n // 1000) + " thousand" + ("" if rest == 0 else " " + int_to_words(rest))
    return str(n)


def norm_en(text: str) -> str:
    t = unicodedata.normalize("NFKC", text).lower()
    t = re.sub(r"(?:₹|rs\.?|inr)\s*(\d[\d,]*)", lambda m: m.group(1) + " rupee", t)
    t = re.sub(r"\d[\d,]*", lambda m: " " + int_to_words(int(m.group(0).replace(",", ""))) + " ", t)
    t = re.sub(r"(\w)['’](\w)", r"\1\2", t)  # it's -> its, so apostrophe spelling never counts
    t = re.sub(r"[^\w\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


# Only the numerals that our Hindi lines and scripts contain; Whisper sometimes writes digits.
_HI_NUMBERS = {"5000": "पांच हजार", "5,000": "पांच हजार", "6": "छह"}
_NUKTA = "़"


def norm_hi(text: str) -> str:
    t = unicodedata.normalize("NFD", text)
    t = t.replace(_NUKTA, "").replace("ँ", "ं")  # nukta out, chandrabindu -> anusvara
    t = unicodedata.normalize("NFC", t)
    for digits, words in _HI_NUMBERS.items():
        t = re.sub(rf"(?<![\d,]){re.escape(digits)}(?![\d,])", f" {words} ", t)
    t = re.sub(r"[।॥।॥]", " ", t)
    t = re.sub(r"[^\w\sऀ-ॿ]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def norm(text: str, lang: str) -> str:
    return norm_hi(text) if lang == "hi" else norm_en(text)
