"""Deterministic cleanup, sentence context and glossary enforcement for Sorani."""
from __future__ import annotations

import re
import unicodedata

_LETTERS = str.maketrans({
    "ي": "ی", "ى": "ی", "ك": "ک", "ة": "ە", "ۀ": "ە", "ھ": "ه", "ﻫ": "ه",
})
# Preserve ZWNJ (U+200C): it prevents unwanted joins in Sorani words.
_INVISIBLE = re.compile(r"[\u061c\u200b\u200d-\u200f\u202a-\u202e\u2060-\u206f\ufeff]")
# Arabic harakat, Quranic marks, superscript alef and tatweel are not used in
# standard Sorani orthography. Remove them before letter normalization.
_DIACRITICS = re.compile(r"[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u08d3-\u08ff]")
_FINAL_HEH = re.compile(r"(?<=[\u0620-\u06ff])ه(?![\u0620-\u06ff])")
_TOKEN_ARTIFACTS = re.compile(
    r"<\s*/?\s*(?:unk|s|pad|mask|eos|bos|sep|cls)\s*\.?\s*>"
    r"|<0x[0-9a-fA-F]{2,4}>"
    r"|<2[a-zA-Z]{2,3}>"
    r"|(?<![\w])(?:eng_Latn|ckb_Arab|arb_Arab)(?![\w])",
    re.IGNORECASE,
)
_ARABIC_LETTER_RANGE = "\u0621-\u064a\u066e-\u06d3\u06d5\u06fa-\u06ff"
_PUNCT_BEFORE = re.compile(r"\s+([،؛؟!:.…])")
_ARABIC_AFTER_PUNCT = re.compile(rf"([،؛؟!:.…])(?=[{_ARABIC_LETTER_RANGE}])")
_LEADING_PUNCT = re.compile(rf"^([،؛؟!]+)\s*(?=[{_ARABIC_LETTER_RANGE}])")
_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!؟…])\s+")
_END = re.compile(r"""[.!?؟…]["'”’)\]]*$""")
_ABBREVIATION = re.compile(r"(?:\b(?:Mr|Mrs|Ms|Dr|Prof|vs|e\.g|i\.e)|\b[A-Z])\.$")

# Common NLLB-200 slips: Arabic function words/phrases that leak into Sorani,
# and a few frequent literal/spelling errors. Keys and values are normalized
# with the same orthographic cleanup below; user/admin glossary entries are
# applied afterwards, so they always take precedence.
_COMMON_PHRASE_FIXES = (
    # Arabic phrases that should be Kurdish.
    ("شكراً جزيلاً", "زۆر سوپاس"),
    ("شكرا جزيلا", "زۆر سوپاس"),
    ("شكراً لك", "سوپاس بۆ تۆ"),
    ("شكرا لك", "سوپاس بۆ تۆ"),
    ("شكراً", "سوپاس"),
    ("شكرا", "سوپاس"),
    ("من فضلك", "تکایە"),
    ("لو سمحت", "تکایە"),
    ("أهلاً وسهلاً", "بەخێربێن"),
    ("أهلا وسهلا", "بەخێربێن"),
    ("أهلاً", "سڵاو"),
    ("أهلا", "سڵاو"),
    ("مرحباً", "سڵاو"),
    ("مرحبا", "سڵاو"),
    ("صباح الخير", "بەیانیت باش"),
    ("مساء الخير", "ئێوارەت باش"),
    ("تصبح على خير", "شەوێکی خۆش"),
    ("كيف حالك", "چۆنی"),
    ("كيف حالكم", "چۆنن"),
    ("ما اسمك", "ناوت چییە"),
    ("ما إسمك", "ناوت چییە"),
    ("أنا آسف", "ببورە"),
    ("أنا أسف", "ببورە"),
    ("آسف", "ببورە"),
    ("لا أعرف", "نازانم"),
    ("لا أفهم", "تێناگەم"),
    ("بالطبع", "بەدڵنیاییەوە"),
    ("حسناً", "باشە"),
    ("حسنا", "باشە"),
    ("أيضاً", "هەروەها"),
    ("أيضا", "هەروەها"),
    ("أحياناً", "هەندێک جار"),
    ("أحيانا", "هەندێک جار"),
    ("دائماً", "هەمیشە"),
    ("دائما", "هەمیشە"),
    ("الآن", "ئێستا"),
    ("الان", "ئێستا"),
    ("ربما", "ڕەنگە"),
    ("لكن", "بەڵام"),
    ("نعم", "بەڵێ"),
    ("كلا", "نەخێر"),
    ("لا", "نەخێر"),
    ("هذا", "ئەمە"),
    ("هذه", "ئەمە"),
    ("ذلك", "ئەوە"),
    ("تلك", "ئەوە"),
    ("هو", "ئەو"),
    ("هي", "ئەو"),
    ("نحن", "ئێمە"),
    ("أنت", "تۆ"),
    ("أنتم", "ئێوە"),
    ("أنا", "من"),
    ("في", "لە"),
    ("على", "لەسەر"),
    ("إلى", "بۆ"),
    ("مع", "لەگەڵ"),
    ("عن", "دەربارەی"),
    ("كان", "بوو"),
    ("كانت", "بوو"),
    ("يجب", "پێویستە"),
    ("أريد", "دەمەوێت"),
    ("نريد", "دەمانەوێت"),
    ("يريد", "دەیەوێت"),
    ("لماذا", "بۆچی"),
    ("كيف", "چۆن"),
    ("متى", "کەی"),
    ("أين", "لە کوێ"),
    ("ماذا", "چی"),
    ("هنا", "لێرە"),
    ("هناك", "لەوێ"),
    ("جيد", "باش"),
    ("جيدة", "باش"),
    ("كبير", "گەورە"),
    ("صغير", "بچووک"),
    ("كثير", "زۆر"),
    ("قليل", "کەم"),
    # Frequent literal or spelling slips in English -> Sorani output.
    ("من تۆم خۆش دەوێت", "تۆم خۆش دەوێت"),
    ("من تۆ خۆش دەوێت", "تۆم خۆش دەوێت"),
    ("من تۆ خۆش دەوێم", "خۆشم دەوێی"),
    ("من تۆم خۆش دەوێم", "خۆشم دەوێی"),
    ("بە شێوەیەکی زۆر", "زۆر"),
    ("بەشێوەیەکی زۆر", "زۆر"),
    ("ژمارەیەکی زۆر لە", "زۆرێک لە"),
    ("بۆ یەکەم جار", "بۆ یەکەمجار"),
    ("چیە", "چییە"),
    ("بەخێر بێن", "بەخێربێن"),
    ("بە خێر بێن", "بەخێربێن"),
    ("بەخێر بێی", "بەخێربێی"),
    ("بە خێر بێی", "بەخێربێی"),
)


def _clean_spaces(text: str) -> str:
    return " ".join(text.split())


def _normalize_punctuation(text: str) -> str:
    text = re.sub(r"(?<!\d),(?!\d)", "،", text)
    text = text.replace("?", "؟").replace(";", "؛")
    leading = _LEADING_PUNCT.match(text)
    if leading:
        text = f"{text[leading.end():].rstrip()}{leading.group(1)}"
    text = _PUNCT_BEFORE.sub(r"\1", text)
    text = re.sub(r"،{2,}", "،", text)
    text = re.sub(r"؛{2,}", "؛", text)
    text = re.sub(r"؟{2,}", "؟", text)
    text = re.sub(r"!{2,}", "!", text)
    text = _ARABIC_AFTER_PUNCT.sub(r"\1 ", text)
    return _clean_spaces(text)


def _clean_base(text: str) -> str:
    # Compatibility normalization folds Arabic presentation forms (e.g. ﻛ/ﻳ)
    # back to base letters so the Kurdish letter map below can fix them too.
    text = unicodedata.normalize("NFKC", str(text or ""))
    text = _INVISIBLE.sub("", text)
    text = _DIACRITICS.sub("", text).translate(_LETTERS)
    text = _TOKEN_ARTIFACTS.sub(" ", text)
    # Preserve medial/initial ه (a consonant); normalize Arabic final ه used in
    # place of the Sorani vowel. Glossary spellings use the same base rules.
    return _clean_spaces(_FINAL_HEH.sub("ە", text))


def _prepare_fix(value: str) -> str:
    return _normalize_punctuation(_clean_base(value))


_FIX_MAP: dict[str, str] = {}
for _wrong, _right in _COMMON_PHRASE_FIXES:
    _key = _prepare_fix(_wrong).casefold()
    _value = _prepare_fix(_right)
    if _key and _value and _key != _value:
        _FIX_MAP[_key] = _value
_FIX_RE = re.compile(
    r"(?<!\w)(?:" + "|".join(re.escape(key) for key in sorted(_FIX_MAP, key=len, reverse=True)) + r")(?!\w)"
)


def _apply_common_phrase_fixes(text: str) -> str:
    if not text:
        return text
    return _FIX_RE.sub(lambda match: _FIX_MAP.get(match.group(0).casefold(), match.group(0)), text)


def _dedupe_repeated_phrases(text: str) -> str:
    """Remove adjacent repeated sentences/chunks caused by NLLB decoding loops."""
    if not text:
        return text
    sentences = _SENTENCE_BOUNDARY.split(text)
    unique_sentences: list[str] = []
    for sentence in sentences:
        if unique_sentences and sentence.strip() == unique_sentences[-1].strip():
            continue
        unique_sentences.append(sentence)
    tokens = " ".join(unique_sentences).split()
    changed = True
    while changed:
        changed = False
        output: list[str] = []
        index = 0
        while index < len(tokens):
            run_end = index + 1
            while run_end < len(tokens) and tokens[run_end] == tokens[index]:
                run_end += 1
            # Keep natural doubles/triples ("زۆر زۆر", laughter); collapse long loops.
            if run_end - index >= 4:
                output.append(tokens[index])
                index = run_end
                changed = True
                continue
            repeated = False
            max_chunk = min(16, (len(tokens) - index) // 2)
            for size in range(max_chunk, 1, -1):
                chunk = tokens[index:index + size]
                end = index + size
                repeats = 0
                while end + size <= len(tokens) and tokens[end:end + size] == chunk:
                    end += size
                    repeats += 1
                if repeats:
                    output.extend(chunk)
                    index = end
                    changed = True
                    repeated = True
                    break
            if repeated:
                continue
            output.append(tokens[index])
            index += 1
        tokens = output
    return " ".join(tokens)


def normalize_sorani(text: str, *, common_fixes: bool = True) -> str:
    """Clean Sorani subtitle text. Set common_fixes=False for glossary values."""
    cleaned = _normalize_punctuation(_clean_base(text))
    if common_fixes and cleaned:
        cleaned = _apply_common_phrase_fixes(cleaned)
        cleaned = _dedupe_repeated_phrases(cleaned)
        cleaned = _normalize_punctuation(cleaned)
    return cleaned.strip()


MAX_CUE_SECONDS = 7.0
MAX_CUE_CHARS = 100


def _sentence_end(text: str) -> bool:
    return bool(_END.search(text) and not _ABBREVIATION.search(text))


def timed_cues(words, offset: float, window_end: float) -> list[dict]:
    """Split on speech, not proportional text lengths. Whisper includes leading spaces."""
    cues = []
    pending = ""
    for word in words:
        if not word.word.strip():
            continue
        start = min(window_end, max(offset, round(offset + word.start, 3)))
        end = min(window_end, max(start, round(offset + word.end, 3)))
        prev = cues[-1] if cues else None
        if prev:
            combined = prev["text"] + word.word
            pause = start - prev["end"]
            # A split subword, e.g. ",000th", belongs to the preceding word.
            if not word.word[0].isspace() or (
                not _sentence_end(prev["text"]) and pause <= .9
                and end - prev["start"] <= MAX_CUE_SECONDS and len(combined) <= MAX_CUE_CHARS
            ):
                prev.update(text=combined, end=max(prev["end"], end))
                continue
            start = max(start, prev["end"])
        if end > start:
            cues.append({"start": start, "end": end, "text": (pending + word.word).strip()})
            pending = ""
        elif prev:
            prev["text"] += word.word
        else:
            # Alignment can give the first word zero duration.
            pending += word.word
    return cues


def merge_sentence_fragments(transcript: dict) -> dict:
    merged: list[dict] = []
    for cue in transcript.get("segments", []):
        text = " ".join(str(cue.get("text") or "").split())
        if not text:
            continue
        current = {**cue, "text": text}
        previous = merged[-1] if merged else None
        if previous:
            combined = f'{previous["text"]} {text}'
            is_open = not _sentence_end(previous["text"])
            if (is_open and current["start"] - previous["end"] <= 0.9
                    and current["end"] - previous["start"] <= MAX_CUE_SECONDS and len(combined) <= MAX_CUE_CHARS):
                previous.update(text=combined, end=max(previous["end"], current["end"]))
                continue
            if current["start"] < previous["end"]:
                if current["end"] <= previous["end"]:
                    previous["text"] = combined
                    continue
                current["start"] = previous["end"]
        merged.append(current)
    return {**transcript, "segments": merged}


def translate_with_glossary(texts, glossary, translate, progress=None):
    terms: dict[str, str] = {}
    for row in glossary:
        if not (isinstance(row, dict) and isinstance(row.get("en"), str) and isinstance(row.get("ckb"), str)):
            continue
        key = row["en"].strip().casefold()
        value = normalize_sorani(row["ckb"], common_fixes=False)
        if key and value:
            terms[key] = value

    matches = None
    if terms:
        alternatives = "|".join(re.escape(term) for term in sorted(terms, key=len, reverse=True))
        matches = re.compile(rf"(?<!\w)({alternatives})(?!\w)", re.IGNORECASE)

    outputs = [normalize_sorani(text) for text in translate(texts, lambda p: progress(p * .85) if progress else None)]
    if progress:
        progress(.85)
    if not matches:
        if progress:
            progress(1)
        return outputs

    for index, source in enumerate(texts):
        found = [terms[m.group().casefold()] for m in matches.finditer(source) if m.group().casefold() in terms]
        if found:
            outputs[index] = normalize_sorani(
                matches.sub(lambda m: terms.get(m.group().casefold(), m.group()), outputs[index]),
                common_fixes=False,
            )
            if any(term not in outputs[index] for term in found):
                # Preserve sentence context normally. Translate around matched
                # terms only when the whole-sentence translation missed a term.
                # `common_fixes=False` on the final join keeps the project
                # glossary authoritative over the built-in phrase fixes.
                parts = matches.split(source)
                fragments = [part.strip() for part in parts[::2] if any(c.isalnum() for c in part)]
                translated = iter(translate(fragments, None)) if fragments else iter(())
                resolved = []
                for part_index, part in enumerate(parts):
                    if part_index % 2:
                        resolved.append(terms.get(part.casefold(), part))
                    elif any(c.isalnum() for c in part):
                        resolved.append(normalize_sorani(next(translated, part)))
                    else:
                        resolved.append(normalize_sorani(part, common_fixes=False))
                outputs[index] = normalize_sorani(" ".join(resolved), common_fixes=False)
        if progress:
            progress(.85 + .15 * (index + 1) / len(texts))
    if progress:
        progress(1)
    return outputs
