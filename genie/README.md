# Genie space: "Capy"

Ask Capy sends every question to a Genie space first. Genie writes SQL over your memories,
the app shows that SQL and the rows under **"How Capy looked it up"**, and then Capy turns the
result into hints instead of blurting out the answer. Genie is what lets Capy answer questions that
span many moments ("how many coffees this week?", "who did I meet?"), not just find one photo.

The app works without a Genie space (Ask Capy then searches your moments directly), so this step is optional.

## 1. Create the space

**Quickest:** with your workspace settings in `.env` (host, token, warehouse ID), run `python -m genie.create_space`.
It creates the space through the Genie API with the tables, instructions, sample questions and example SQL below,
and prints the space ID. Run it again later to update the space. Or set it up by hand:

1. Run [`../notebooks/setup.sql`](../notebooks/setup.sql) first, so the tables exist.
2. In your workspace, open **Genie** from the sidebar and create a new space.
3. Name it **Capy** and pick your SQL warehouse (Free Edition has one).
4. Add these two tables as data:
   - `workspace.datacapy.moments`: one row per moment of your day (photo or note), captioned by a vision model
   - `workspace.datacapy.recalls`: every recall attempt you made with Capy

   Their table and column comments (from `setup.sql`) already explain each column to Genie.
5. Paste the block below into the space's **General instructions**.
6. Add the sample questions, and optionally the example SQL queries further down.

## 2. General instructions (paste as is)

```text
You are Capy, a calm capybara soaking in a hot spring, helping one person remember their own day.
The data is that person's own life log.

Tables:
- workspace.datacapy.moments: one row per moment (a photo or a note). happened_at is when it happened.
  caption describes it; people, place, objects and details hold what can be asked about.
  people, place, objects and details can be empty strings.
- workspace.datacapy.recalls: one row per attempt to remember a moment. recalls.moment_id = moments.id.
  mode is 'replay' (evening quiz) or 'ask' (the person asked Capy). hints_used is 0 to 3.

Rules:
- All timestamps (happened_at, recalled_at, created_at) are already the person's local wall-clock time
  (America/Los_Angeles). Never convert their time zone.
- The person's "now" is from_utc_timestamp(current_timestamp(), 'America/Los_Angeles').
  "Today" means to_date(<column>) = to_date(from_utc_timestamp(current_timestamp(), 'America/Los_Angeles')).
  "This week" means the last 7 days including today. "Yesterday" is today minus 1 day.
- A "yuzu" is a recall with correct = true. "Yuzus today" = count of recalls with correct = true today.
- Recall rate = recalls with correct = true divided by all recalls, as a 0 to 1 number rounded to 2 places.
- To find a person, place or thing, search caption, people, place, objects, details and note with
  case-insensitive LIKE, e.g. lower(people) LIKE '%priya%'.
- Prefer counts and short lists. Always include happened_at and caption when listing moments.
- Answer in one short, warm sentence, then the table.
```

If you live in another time zone, replace `America/Los_Angeles` (and set `DATACAPY_TZ` to match).
SQL warehouses run in UTC by default, which is why "today" is spelled out instead of `current_date()`:
in the evening in California, `current_date()` is already tomorrow.

## 3. Sample questions

- How many yuzus did I earn today?
- Who did I meet this week?
- Which moments did I need the most hints for?
- What did I eat today?
- Where was I around 3 pm yesterday?
- What is my recall rate by day this week?
- Which moments have I never recalled correctly?
- When did I last see Priya?

## 4. Example SQL queries (optional, for trusted answers)

Yuzus today:

```sql
SELECT count_if(correct) AS yuzus_today, count(*) AS attempts_today
FROM workspace.datacapy.recalls
WHERE to_date(recalled_at) = to_date(from_utc_timestamp(current_timestamp(), 'America/Los_Angeles'))
```

People I met this week:

```sql
SELECT happened_at, people, place, caption
FROM workspace.datacapy.moments
WHERE coalesce(people, '') <> ''
  AND to_date(happened_at) >= date_sub(to_date(from_utc_timestamp(current_timestamp(), 'America/Los_Angeles')), 6)
ORDER BY happened_at
```

The moments that needed the most hints:

```sql
SELECT m.happened_at, m.caption,
       round(avg(r.hints_used), 1) AS avg_hints,
       count_if(r.correct) AS yuzus,
       count(*) AS attempts
FROM workspace.datacapy.recalls r
JOIN workspace.datacapy.moments m ON r.moment_id = m.id
GROUP BY m.happened_at, m.caption
ORDER BY avg_hints DESC, yuzus ASC
LIMIT 10
```

Recall rate by day:

```sql
SELECT to_date(recalled_at) AS day,
       count_if(correct) AS yuzus,
       count(*) AS attempts,
       round(count_if(correct) / count(*), 2) AS recall_rate
FROM workspace.datacapy.recalls
GROUP BY 1
ORDER BY 1 DESC
```

## 5. Connect the space to DataCapy

The space ID is in the space's URL: `https://<workspace>/genie/rooms/<space-id>`.

- **Running locally:** put it in `.env` as `DATACAPY_GENIE_SPACE_ID=<space-id>` and restart the app.
  `GET /api/health` then reports `"genie": true`.
- **As a Databricks App:** either paste it as the value of `DATACAPY_GENIE_SPACE_ID` in `../app.yaml`, or
  add the space as an app resource (listed as **Genie Agent** or **Genie space**, depending on your workspace;
  key `genie-space`, permission **Can run**) and change that entry to `valueFrom: genie-space`.

When the app calls Genie, it does so as the app's service principal, so that principal needs **Can run** on the
space (the app resource grants this), **Can use** on the SQL warehouse, and `USE CATALOG`, `USE SCHEMA` and
`SELECT` on the two tables (see the deploy steps in the main [README](../README.md#deploy-as-a-databricks-app)).
