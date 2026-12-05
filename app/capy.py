"""Capy's brain: captions, evening replay questions, hint ladders and gentle grading.

Capy never just answers. It gives hints that get stronger, because the effort of
recalling is what makes a memory stick (the testing effect).
"""
import json
import random
import re

from . import llm

PERSONA = (
    "You are Capy, a calm, kind capybara soaking in a hot spring with a yuzu on your head. "
    "You help a person remember their own day by giving hints, never by lecturing. "
    "Your lines are short (under 20 words), warm and a little sleepy. No emoji."
)

HINT_RULES = (
    "Write exactly 3 hints that get more specific and never contain the answer itself: "
    "hint 1 sets the scene (time, place, what you were doing); "
    "hint 2 gives a related detail or the category of the answer; "
    "hint 3 is a strong cue such as the first letter, the number of words, or a rhyme."
)

CAPTION_SYSTEM = (
    "You turn a photo from someone's day into a memory record they can be quizzed on later. "
    "Reply with only a JSON object with these string keys: "
    "caption (one or two vivid past-tense sentences in second person that name the most memorable specifics: "
    "who, what was said or shown, text on screens or signs, numbers, food; e.g. 'You split a pepperoni pizza with Sam while the slide showed the Q3 roadmap.'), "
    "people (names only if visible on a badge or slide or given in the note, otherwise short descriptions "
    "like 'person in a green hoodie'; empty string if nobody), "
    "place (as specific as the photo allows), "
    "objects (3 to 6 notable things, comma-separated), "
    "details (2 or 3 specific, quizzable facts as 'Label: value' pairs separated by semicolons, "
    "e.g. 'Room number: 214; Sam's shirt: red plaid', taken from visible text, numbers, colors, food or the note). "
    "Treat the user's note as true. Never invent names."
)

REPLAY_SYSTEM = PERSONA + " " + (
    "You write an evening memory replay. Given moments from the user's day, pick the most memorable ones "
    "(people, conversations and specific details beat generic scenery) and write one recall question per "
    "chosen moment. Each question starts from a cue (the time and/or place) and asks for one specific thing "
    "the user saw, heard or did: who, what they were building, what was on the slide, what they ate. "
    "The answer must be stated in that moment's record. " + HINT_RULES + " "
    'Reply with only JSON: {"questions": [{"moment_id": str, "question": str, "answer": str (short), '
    '"hints": [str, str, str], "capy_line": str}]}'
)

ASK_SYSTEM = PERSONA + " " + (
    "The user is trying to remember something from their own day. Using their moment records "
    "(and a database lookup, if given), find the answer. Do not reveal it: the user should recall it. "
    + HINT_RULES + " If no moment answers the question, set found to false and use capy_line to say so kindly. "
    'Reply with only JSON: {"found": bool, "moment_id": str, "answer": str (short), '
    '"hints": [str, str, str], "capy_line": str}'
)

GRADE_SYSTEM = PERSONA + " " + (
    "Grade the user's attempt to recall something. Be generous: synonyms, nicknames, partial names and "
    "paraphrases that show they remember count. verdict is 'correct' if they remembered it, 'close' if partly "
    "(for example the right person but the wrong detail), otherwise 'wrong'. capy_line reacts in character; "
    "if not correct, encourage without giving the answer away. "
    'Reply with only JSON: {"verdict": "correct" | "close" | "wrong", "capy_line": str}'
)

YAY = ["Yes! Plop, a yuzu for you.", "You remembered! Into the onsen it goes.",
       "That's it. Capy is very proud.", "Warm and safe. Well remembered."]


def _s(v) -> str:
    if v is None:
        return ""
    if isinstance(v, list):
        return ", ".join(_s(x) for x in v if x)
    return str(v).strip()


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", (s or "").lower()).strip()


def _brief(m: dict) -> dict:
    out = {"moment_id": m["id"], "time": m.get("happened_at", "")[11:16]}
    for k in ("caption", "people", "place", "objects", "details", "note"):
        if m.get(k):
            out[k] = m[k][:400]
    return out


def _strong_cue(answer: str) -> str:
    a = answer.strip().rstrip(".!?")
    digits = re.sub(r"\D", "", a)
    if digits and digits == re.sub(r"\s", "", a):
        return f"It's a {len(digits)}-digit number that starts with {digits[0]}."
    words = a.split()
    if len(words) == 1:
        return f"It starts with '{a[:1].upper()}' and has {len(re.sub(r'[^A-Za-z]', '', a))} letters."
    return f"It's {len(words)} words, starting with '{a[:1].upper()}'."


_COUNTS = re.compile(r"\b(letters?|words?|digits?|characters?|syllables?)\b", re.I)


def _hints(raw, answer: str = "") -> list[str]:
    hints = [_s(h) for h in (raw or []) if _s(h)][:3]
    if answer and len(answer) > 2:  # a hint must never give the answer away
        hints = [re.sub(re.escape(answer.rstrip(".")), "___", h, flags=re.I) for h in hints]
    numeric = bool(re.fullmatch(r"[\d\s.,]+", answer or ""))
    if answer and len(hints) == 3 and (numeric or _COUNTS.search(hints[2])):
        hints[2] = _strong_cue(answer)  # models miscount letters and words, and give numbers away, so do it here
    return hints or ["Think back to where you were."]


@llm.traced("caption_moment")
def caption(jpeg: bytes | None, note: str, when: str) -> dict:
    if not llm.available():
        return {"caption": note or "A moment from your day.", "people": "", "place": "", "objects": "",
                "details": note}
    text = f"Time: {when}\nUser's note: {note or '(none)'}"
    if jpeg:
        content = [{"type": "text", "text": text}, llm.image_part(jpeg)]
        out = llm.complete_json(CAPTION_SYSTEM, content, kind="vision", max_tokens=600)
    else:
        out = llm.complete_json(CAPTION_SYSTEM, text + "\nThere is no photo; use the note only.", max_tokens=1500)
    return {k: _s(out.get(k)) for k in ("caption", "people", "place", "objects", "details")}


@llm.traced("make_replay")
def replay(moments: list[dict], count: int) -> list[dict]:
    if not moments:
        return []
    by_id = {m["id"]: m for m in moments}
    if not llm.available():
        return _offline_replay(moments, count)
    payload = json.dumps([_brief(m) for m in moments[-60:]], ensure_ascii=False)
    out = llm.complete_json(REPLAY_SYSTEM, f"Write {min(count, len(moments))} questions.\nMoments:\n{payload}",
                            max_tokens=3000)
    questions = []
    for q in out.get("questions", []):
        mid = _s(q.get("moment_id"))
        if mid not in by_id or not q.get("question") or not q.get("answer"):
            continue
        questions.append({"moment_id": mid, "question": _s(q["question"]), "answer": _s(q["answer"]),
                          "hints": _hints(q.get("hints"), _s(q["answer"])), "capy_line": _s(q.get("capy_line")),
                          "happened_at": by_id[mid]["happened_at"]})
    return questions[:count]


@llm.traced("ask_capy")
def ask(question: str, moments: list[dict], genie: dict | None = None) -> dict:
    if not llm.available():
        return _offline_ask(question, moments)
    parts = [f"Question: {question}",
             "Moments:\n" + json.dumps([_brief(m) for m in moments[-80:]], ensure_ascii=False)]
    if genie and (genie.get("text") or genie.get("rows")):
        lookup = {k: genie.get(k) for k in ("text", "columns", "rows")}
        parts.append("Database lookup by Genie:\n" + json.dumps(lookup, ensure_ascii=False)[:4000])
    # Reasoning models spend part of max_tokens thinking, so leave room; and try twice before giving up.
    for _ in range(2):
        out = llm.complete_json(ASK_SYSTEM, "\n\n".join(parts), max_tokens=1600)
        mid, answer = _s(out.get("moment_id")), _s(out.get("answer"))
        if out.get("found") is not False and answer:
            return {"found": True, "moment_id": mid if any(m["id"] == mid for m in moments) else "",
                    "answer": answer, "hints": _hints(out.get("hints"), answer), "capy_line": _s(out.get("capy_line"))}
    # Still nothing: search the moments directly before telling the user Capy can't find it.
    fallback = _offline_ask(question, moments)
    if fallback.get("found"):
        fallback["capy_line"] = _s(out.get("capy_line")) or fallback["capy_line"]
        return fallback
    return {"found": False, "moment_id": "", "answer": "", "hints": [], "capy_line": _s(out.get("capy_line"))}


@llm.traced("grade_recall")
def grade(question: str, answer: str, attempt: str) -> dict:
    a, t = _norm(answer), _norm(attempt)
    if t and a and (t == a or (len(a) > 2 and a in t)):
        return {"verdict": "correct", "capy_line": random.choice(YAY)}
    if not llm.available():
        overlap = set(a.split()) & set(t.split())
        verdict = "correct" if a and len(overlap) >= max(1, len(a.split()) // 2) else ("close" if overlap else "wrong")
        line = {"correct": random.choice(YAY), "close": "So close! Keep going.", "wrong": "Hmm, not quite. Try a hint."}
        return {"verdict": verdict, "capy_line": line[verdict]}
    out = llm.complete_json(GRADE_SYSTEM, f"Question: {question}\nTrue answer: {answer}\nUser's attempt: {attempt}",
                            max_tokens=700)
    verdict = out.get("verdict") if out.get("verdict") in ("correct", "close", "wrong") else "wrong"
    return {"verdict": verdict, "capy_line": _s(out.get("capy_line"))}


# ---------- offline mode (DATACAPY_OFFLINE=1) ----------
# Rule-based stand-ins so the app runs with no workspace (demo mode, UI work). They quiz on
# "Label: value" pairs in a moment's details and on named people, and mask the answer out of the caption.

_STOP = set("a an the of to in at on it is was were my me i you your did do does what whats where who which "
            "how again when that this with for and or".split())


def _clock(ts: str) -> str:
    try:
        h, mins = int(ts[11:13]), ts[14:16]
    except (ValueError, IndexError):
        return "earlier"
    return f"{(h % 12) or 12}:{mins} {'AM' if h < 12 else 'PM'}"


def _words(text: str) -> set[str]:
    return {w.rstrip("s") for w in _norm(text).split() if w not in _STOP}


def _facts(m: dict) -> list[dict]:
    facts = []
    person = re.match(r"\s*([A-Z][a-z]+)\b", m.get("people", "") or "")
    if person and person.group(1).lower() not in _STOP:
        facts.append({"label": "who", "q": "who did you meet?", "a": person.group(1)})
    for part in re.split(r"[;\n]", m.get("details", "") or ""):
        label, sep, value = part.partition(":")
        label, value = label.strip(), value.strip().rstrip(".")
        if sep and label and value and len(label) <= 40:
            lab = label[0].lower() + label[1:]
            if not re.match(r"(his|her|my|your|their|our|its|the)\b", lab):
                lab = "the " + lab
            facts.append({"label": label, "q": f"what was {lab}?", "a": value})
    return facts


def _offline_hints(m: dict, answer: str) -> list[str]:
    objs = [o.strip() for o in (m.get("objects") or "").split(",")
            if o.strip() and _norm(answer) not in _norm(o)][:2]
    scene = (f"Picture it: {' and '.join(objs)}." if objs
             else f"It was around {_clock(m.get('happened_at', ''))}" + (f", at {m['place']}." if m.get("place") else "."))
    masked = re.sub(re.escape(answer), "___", m.get("caption", ""), flags=re.I) if answer else ""
    if "___" not in masked or not masked.replace("___", "").strip(" .,"):
        masked = "Think about who was there and what you could see."
    detail = masked
    return [scene, detail, _strong_cue(answer)]


def _question(m: dict, fact: dict | None) -> dict:
    when = _clock(m.get("happened_at", ""))
    if fact:
        cue = f"Around {when}" + (f" at {m['place']}" if m.get("place") else "")
        question, answer = f"{cue}: {fact['q']}", fact["a"]
    else:
        question, answer = f"What happened around {when}?", m.get("note") or m.get("caption") or "something"
    return {"moment_id": m["id"], "question": question, "answer": answer,
            "hints": _offline_hints(m, answer), "happened_at": m.get("happened_at", "")}


def _offline_replay(moments: list[dict], count: int) -> list[dict]:
    def score(m):
        facts = _facts(m)
        return 2 if facts and facts[0]["label"] == "who" else (1 if facts else 0)
    ranked = sorted(moments, key=lambda m: -score(m))[:count]  # stable: earlier moments win ties
    out = []
    for m in sorted(ranked, key=lambda m: m.get("happened_at", "")):
        facts = _facts(m)
        q = _question(m, facts[0] if facts else None)
        q["capy_line"] = "Let's soak in this one."
        out.append(q)
    return out


def _offline_ask(question: str, moments: list[dict]) -> dict:
    words = _words(question)
    best, score = None, 0
    for m in moments:
        s = len(words & _words(" ".join(m.get(k, "") or "" for k in
                                         ("caption", "people", "place", "objects", "details", "note"))))
        if s > score:
            best, score = m, s
    if not best:
        return {"found": False, "capy_line": "I can't find that one in my onsen."}
    facts = _facts(best)
    fact = max(facts, key=lambda f: len(words & _words(f["label"])) + (1 if f["label"] == "who" and "who" in
                                                                       _norm(question).split() else 0),
               default=None)
    q = _question(best, fact)
    return {"found": True, "moment_id": best["id"], "answer": q["answer"], "hints": q["hints"],
            "capy_line": "I know this one. Try to remember first."}
