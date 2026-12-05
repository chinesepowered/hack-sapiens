"""Create the "Capy" Genie space over DataCapy's two tables with the Genie API.

    python -m genie.create_space

Prints the new space ID: put it in DATACAPY_GENIE_SPACE_ID (.env locally, app.yaml on Databricks Apps).
If DATACAPY_GENIE_SPACE_ID is already set, it updates that space's instructions and examples instead.
Uses the same workspace, warehouse, catalog and schema settings as the app.
"""
import itertools
import json

from databricks.sdk import WorkspaceClient

from app import config

C, S, TZ = config.CATALOG, config.SCHEMA, config.TZ
MOMENTS, RECALLS = f"{C}.{S}.moments", f"{C}.{S}.recalls"
TODAY = f"to_date(from_utc_timestamp(current_timestamp(), '{TZ}'))"

INSTRUCTIONS = f"""You are Capy, a calm capybara soaking in a hot spring, helping one person remember their own day.
The data is that person's own life log.
Tables: {MOMENTS} has one row per moment (a photo or a note); happened_at is when it happened, caption describes it,
and people, place, objects and details hold what can be asked about (any of them can be an empty string).
{RECALLS} has one row per attempt to remember a moment (recalls.moment_id = moments.id); mode is 'replay'
(evening quiz) or 'ask' (the person asked Capy); hints_used is 0 to 3.
All timestamps are already the person's local wall-clock time ({TZ}); never convert them.
"Today" means to_date(<column>) = {TODAY}. "This week" means the last 7 days including today.
A "yuzu" is a recall with correct = true. Recall rate = correct recalls / all recalls, rounded to 2 places.
Any question about something the person saw, used, ate, read or left somewhere (a number, a name, an object,
text on a sign or slide) is answered from moments: search caption, people, place, objects, details and note
together with case-insensitive LIKE on the key words, and return happened_at, caption and details.
Prefer counts and short lists; include happened_at and caption when listing moments.
Answer in one short, warm sentence."""

QUESTIONS = ["How many yuzus did I earn today?", "Who did I meet today?", "What did I eat today?",
             "Which moments did I need the most hints for?", "What is my recall rate by day?"]

EXAMPLES = [
    ("How many yuzus did I earn today?",
     f"SELECT count_if(correct) AS yuzus_today, count(*) AS attempts_today\nFROM {RECALLS}\n"
     f"WHERE to_date(recalled_at) = {TODAY}"),
    ("Who did I meet today?",
     f"SELECT happened_at, people, place, caption\nFROM {MOMENTS}\n"
     f"WHERE coalesce(people, '') <> '' AND to_date(happened_at) = {TODAY}\nORDER BY happened_at"),
    ("Where did I park my bike?",
     f"SELECT happened_at, caption, place, details\nFROM {MOMENTS}\n"
     "WHERE lower(concat_ws(' ', caption, people, place, objects, details, note)) LIKE '%bike%'\n"
     "ORDER BY happened_at DESC\nLIMIT 5"),
    ("Which moments did I need the most hints for?",
     f"SELECT m.happened_at, m.caption, round(avg(r.hints_used), 1) AS avg_hints, count_if(r.correct) AS yuzus\n"
     f"FROM {RECALLS} r JOIN {MOMENTS} m ON r.moment_id = m.id\n"
     "GROUP BY m.happened_at, m.caption\nORDER BY avg_hints DESC, yuzus ASC\nLIMIT 10"),
]


def build() -> dict:
    ids = (f"ca9b{n:028x}" for n in itertools.count(1))  # 32 lowercase hex chars, increasing, so lists stay sorted
    lines = lambda sql: [line + "\n" for line in sql.split("\n")[:-1]] + [sql.split("\n")[-1]]
    return {
        "version": 2,
        "config": {"sample_questions": [{"id": next(ids), "question": [q]} for q in QUESTIONS]},
        "data_sources": {"tables": [
            {"identifier": MOMENTS, "description": ["One row per moment of the person's day, captioned by a vision model"]},
            {"identifier": RECALLS, "description": ["Every attempt to recall a moment; correct = true is a yuzu"]},
        ]},
        "instructions": {
            "text_instructions": [{"id": next(ids), "content": [INSTRUCTIONS]}],
            "example_question_sqls": [{"id": next(ids), "question": [q], "sql": lines(sql)} for q, sql in EXAMPLES],
            "join_specs": [{"id": next(ids), "left": {"identifier": RECALLS, "alias": "recalls"},
                            "right": {"identifier": MOMENTS, "alias": "moments"},
                            "sql": ["`recalls`.`moment_id` = `moments`.`id`", "--rt=FROM_RELATIONSHIP_TYPE_MANY_TO_ONE--"]}],
        },
    }


def main() -> None:
    if not config.WAREHOUSE_ID:
        raise SystemExit("Set DATABRICKS_WAREHOUSE_ID (and DATABRICKS_HOST / DATABRICKS_TOKEN) first.")
    if config.GENIE_SPACE_ID:  # already made: bring its instructions and examples up to date
        WorkspaceClient().genie.update_space(config.GENIE_SPACE_ID, serialized_space=json.dumps(build()))
        print(f"Updated Genie space {config.GENIE_SPACE_ID}")
        return
    space = WorkspaceClient().genie.create_space(
        warehouse_id=config.WAREHOUSE_ID, serialized_space=json.dumps(build()), title="Capy",
        description="Ask Capy about your day: what happened, who was there, and how many yuzus you earned.")
    print(f"Created Genie space 'Capy': {space.space_id}")
    print(f"Set DATACAPY_GENIE_SPACE_ID={space.space_id}")


if __name__ == "__main__":
    main()
