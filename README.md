# DataCapy

**Remember your day yourself. Capy gives hints, not answers.**

**[Watch the 3-minute demo video](https://www.youtube.com/watch?v=vvWbEszrw6o)** · Track: **Memory and Senses** · Built on **Databricks**, running on Free Edition

[![DataCapy: watch the 3-minute demo on YouTube](docs/demo-video.jpg)](https://www.youtube.com/watch?v=vvWbEszrw6o)

DataCapy is a capybara in a hot spring that helps you remember your own day. As the day goes, you feed it
photos and quick notes, and a vision model on Databricks turns each one into a captioned moment in a Delta table.
In the evening, Capy quizzes you on your day and gives you hints, never the answer first, because the effort of
recalling is what makes a memory stick. Every memory you pull back yourself drops a yuzu into Capy's onsen.

---

## The problem

We photograph everything and remember less of it.

- **Taking the photo can replace remembering.** People who photographed objects on a museum tour later remembered
  fewer of them, and fewer details about them, than people who only looked (Henkel, 2014).
- **Search hands back the answer and skips the remembering.** When we expect information to stay available, we
  remember where to find it rather than the thing itself (Sparrow, Liu & Wegner, 2011). Camera-roll search,
  "memories" slideshows and AI assistants that answer "what did I do on Tuesday?" all work this way.
- **What does build memory is effortful recall.** Practising retrieval beats re-reading for long-term retention,
  even though re-reading feels like it works better at the time (Roediger & Karpicke, 2006).

Every everyday tool for our own memories is a lookup tool. None of them asks us to do the remembering.

## Our solution

DataCapy keeps your day as data on Databricks and turns it into a short, calm ritual where **you** do the recalling.
Capy never remembers for you; it gives your memory reps. Enhance the human, don't replace them.

| | What happens |
|---|---|
| **Feed Capy** | Drop in photos from your day (or type or say a note). A vision model writes a caption plus who was there, where, notable objects and *quizzable details*: the text on a slide, the number on a locker, what you ate. The time comes from the photo's EXIF data when it has it, so the day stays in order. |
| **Replay my day** | In the evening Capy picks the most memorable moments and asks one cued question about each, for example *"Around 3 pm, over coffee, what was Jonah building?"* You answer first, by typing or speaking. Stuck? A three-step hint ladder: the scene, then a related detail, then a strong cue such as the first letter. Capy grades generously (nicknames and paraphrases count) and only shows the answer when you ask for it. |
| **Ask Capy** | When you're trying to remember something ("where did I leave my bag?"), Capy finds it but starts with a hint. Your question also goes to a Genie space over your tables, so questions across many moments ("who did I meet this week?") work too, and the SQL Genie wrote is shown right in the app. |
| **The onsen** | Each memory you recall yourself drops a yuzu into Capy's hot spring, with a splash. Today's tally sits at the top; every attempt is logged in Delta, so you can see which memories fade. |

**Senses, not just storage:** you see your day again through your photos, answer out loud with your voice, and
Capy can read its lines aloud with the browser's built-in speech. The onsen is a little living scene (steam,
blinking, a happy hop) that rewards effort without streaks or guilt.

---

## Sponsors used: Databricks

DataCapy is built end to end on Databricks and runs on a Free Edition workspace. These are the products it uses:

| Databricks product | What DataCapy uses it for | Where in the code |
|---|---|---|
| **Foundation Model APIs** (pay-per-token) | Vision model captions each photo; text model writes replay questions and hint ladders, finds answers for Ask Capy, and grades recall. Endpoints are picked automatically from the workspace's `databricks-*` models, with fallback. | `app/llm.py`, `app/capy.py` |
| **Unity Catalog** | Volume `workspace.datacapy.photos` holds the photos; the schema, tables and column comments are governed in UC. | `app/dbx.py` (`upload`, `download`), `app/store.py` (`setup_sql`), `notebooks/setup.sql` |
| **Delta Lake** | Two tables: `moments` (your day) and `recalls` (every attempt, hints used, right or wrong). | `app/store.py` (`DeltaStore`) |
| **Databricks SQL warehouse** + Statement Execution API | Every read and write from the app, as parameterized SQL; the yuzu tally is a `count_if` query. | `app/dbx.py` (`sql`), `app/store.py` |
| **AI/BI Genie** | A Genie space named "Capy" over both tables answers lookups for Ask Capy through the Genie Conversation API; its SQL and rows are shown in the UI. | `app/dbx.py` (`genie_ask`), `app/main.py` (`/api/genie`), `genie/create_space.py`, `genie/README.md` |
| **MLflow Tracing** | Every caption, replay, ask and grade call is traced to the `/Shared/datacapy` experiment, with prompts, outputs, latency and the endpoint used. | `app/llm.py` (`setup_tracing`, `traced`) |
| **Databricks Apps** | Hosts the FastAPI server and the onsen UI, signed in as the app's service principal. | `app.yaml`, `app/main.py` |
| **Lakeflow Jobs** (batch, optional) | A notebook job that captions photos dropped straight into the Volume, using the same code as the app. | `notebooks/caption_volume.py` |

### Foundation Model APIs: Capy's eyes and brain

- **What:** four prompts in `app/capy.py`, all returning strict JSON:
  `caption` (vision: caption, people, place, objects, details; it treats your note as true and never invents names),
  `replay` (picks memorable moments, writes a cue-first question and three escalating hints whose answer must be in
  that moment's record), `ask` (finds the answer but doesn't reveal it) and `grade` (correct / close / wrong, generous
  with synonyms and partial names; exact matches skip the model entirely).
  Code checks every hint ladder: a hint that contains the answer gets it blanked out, and when hint 3 counts letters,
  words or digits, the count is computed in code, because models miscount them.
- **How:** one OpenAI-compatible client from the Databricks SDK
  (`WorkspaceClient().serving_endpoints.get_open_ai_client()`), so there are no model API keys in the app.
  `llm.candidates()` lists the workspace's serving endpoints, keeps the `databricks-*` chat models, and ranks them
  for each job. On our Free Edition workspace it picked `databricks-llama-4-maverick` for vision (it reads the text on
  slides, signs and lockers in the photos) and `databricks-gpt-oss-120b` for text. If an endpoint refuses, for example because of a
  Free Edition limit, the next one is tried and the one that worked moves to the front.
  `DATACAPY_VISION_MODEL` / `DATACAPY_TEXT_MODEL` pin a specific endpoint. `GET /api/health` shows what was picked.
- **Why it matters:** good hints have to be grounded in what was actually in the photo (the badge, the slide, the
  locker number), which needs a multimodal model; auto-picking makes the app run on any workspace without edits.

### Unity Catalog: your photos, governed

- **What:** photos uploaded in the app are resized to at most 1280 px and stored at
  `/Volumes/workspace/datacapy/photos/<date>/<id>.jpg` through the Files API, then served back by `/api/photo/{id}`
  with a local cache. Tables and every column carry comments (`setup_sql()` in `app/store.py`).
- **Why it matters:** a life log is personal data. It lives in your own workspace under Unity Catalog permissions,
  and the app's service principal gets only the grants it needs. The column comments also teach Genie what a
  "yuzu" is.

### Delta Lake: your day as data

- **What:** `moments` (one row per moment: `happened_at`, `image_path`, `caption`, `people`, `place`, `objects`,
  `details`, `note`) and `recalls` (one row per attempt: `question`, `answer`, `attempt`, `hints_used`, `correct`,
  `mode` = replay or ask, `recalled_at`). Times are local wall-clock time (`DATACAPY_TZ`).
- **Why it matters:** recall history is the interesting dataset: which memories fade, how many hints you needed,
  how your recall rate changes over a week. Because it's Delta, Genie, notebooks and dashboards can all use it.

### Databricks SQL warehouse and the Statement Execution API

- **What:** `dbx.sql()` runs every statement on the warehouse with named, typed parameters (`:id`, `:happened_at` as
  `TIMESTAMP`, `:correct` as `BOOLEAN`, ...), never by pasting user input into SQL. It polls long statements and pages
  through result chunks. The daily yuzu tally is one `count_if` query; moments are cached for 30 seconds to keep
  the UI quick.
- **Why it matters:** the app needs no Spark cluster, just Free Edition's single 2X-Small serverless warehouse.

### AI/BI Genie: the "Capy" space

- **What:** Ask Capy first sends your question to a Genie space over `moments` and `recalls`
  (`w.genie.start_conversation_and_wait`), collects Genie's text, SQL and up to 25 rows, and shows them under
  *"How Capy looked it up"*. That result is then passed to the text model, which turns it into hints instead of an
  answer. Setup, instructions and sample questions are in [`genie/README.md`](genie/README.md).
- **Why it matters:** Genie answers questions that span many moments ("how many yuzus this week?", "who did I meet?")
  that a single-photo search can't, and showing its SQL keeps Capy transparent.

### MLflow Tracing: every hint is inspectable

- **What:** on start-up the app points MLflow at the workspace (`set_tracking_uri("databricks")`), uses the
  `/Shared/datacapy` experiment and turns on `mlflow.openai.autolog()`. Each Capy function is also a named span
  (`caption_moment`, `make_replay`, `ask_capy`, `grade_recall`).
- **Why it matters:** you can open any question or hint Capy produced and see the exact prompt, the model's JSON, the
  latency and which endpoint answered, which makes it easy to check that a hint never gives the answer away.

### Databricks Apps: one deployable app

- **What:** `app.yaml` runs `python -m app.main`, a single FastAPI process that serves the API and the static UI on the
  platform's port. Everything it connects to comes in as an app resource: the SQL warehouse, the Genie space, the text
  and vision model endpoints and the MLflow experiment (`valueFrom: sql-warehouse`, `genie-space`, `text-model`,
  `vision-model`). Authentication is the app's service principal, so there are no tokens or IDs in the code.
  [`deploy_app.py`](deploy_app.py) creates the app, its resources and its grants with the Databricks SDK, then deploys.
- **Why it matters:** the same code runs locally with a personal token in `.env` and in the workspace as an app.

### Lakeflow Jobs: photos from anywhere

- **What:** `notebooks/caption_volume.py` lists photos in the Volume (date folders included), skips any already in
  `moments`, captions the rest with the same `capy.caption()` and inserts them with the same `DeltaStore` the app uses.
  It uses EXIF time when present, otherwise the file's time. Run it on a schedule or with a file arrival trigger on
  the Volume.
- **Why it matters:** the app is only one way in. Anything that can put a photo in the Volume, such as a phone upload
  or another pipeline, feeds Capy.

---

## Architecture

```mermaid
flowchart TB
  subgraph browser["Browser: the onsen UI (static/)"]
    UI["Feed · Replay · Ask Capy · Memories<br/>SVG onsen, mic input, read-aloud"]
  end
  subgraph app["Databricks App: FastAPI (app/main.py)"]
    API["REST API<br/>/api/moments · /api/replay · /api/check<br/>/api/recall · /api/genie · /api/ask"]
    BRAIN["Capy's brain (app/capy.py)<br/>caption · replay · ask · grade"]
  end
  subgraph ws["Databricks workspace"]
    VOL[("Unity Catalog Volume<br/>workspace.datacapy.photos")]
    FM["Foundation Model APIs<br/>vision + text endpoints"]
    WH["SQL warehouse<br/>Statement Execution API"]
    DELTA[("Delta tables<br/>moments · recalls")]
    GENIE["Genie space 'Capy'"]
    MLF["MLflow experiment<br/>/Shared/datacapy"]
    JOB["Lakeflow Job<br/>notebooks/caption_volume.py"]
  end
  UI <--> API
  API --> BRAIN
  API -- "photos (Files API)" --> VOL
  BRAIN -- "prompts + photos" --> FM
  BRAIN -. "traces" .-> MLF
  API -- "parameterized SQL" --> WH
  WH --> DELTA
  API -- "questions" --> GENIE
  GENIE -- "generated SQL" --> WH
  JOB -- "new photos" --> VOL
  JOB -- "captions" --> FM
  JOB -- "inserts" --> WH
```

### How a replay works

```mermaid
sequenceDiagram
  participant You
  participant UI as Onsen UI
  participant App as FastAPI app
  participant FM as Foundation Model APIs
  participant SQL as SQL warehouse + Delta
  You->>UI: Replay my day
  UI->>App: POST /api/replay
  App->>SQL: read today's moments
  App->>FM: moments in, questions and 3-step hint ladders out (JSON)
  App-->>UI: questions
  UI-->>You: Around 3 pm, over coffee, what was Jonah building?
  You->>UI: an answer, or "Hint"
  UI->>App: POST /api/check
  App->>FM: grade generously (exact matches skip the model)
  App-->>UI: correct
  UI->>App: POST /api/recall
  App->>SQL: insert into recalls, then count today's yuzus
  UI-->>You: Plop! A yuzu lands in the onsen
```

**Ask Capy** is the same loop started by you: `/api/genie` asks the Genie space, `/api/ask` turns Genie's rows and
your moments into an answer plus hints, and the card opens with the first hint already showing.

---

## Try it

### Run locally against your Databricks workspace

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env    # set DATABRICKS_HOST, DATABRICKS_TOKEN, DATABRICKS_WAREHOUSE_ID
python -m app.main      # open http://localhost:8000
```

### Set up the workspace (Free Edition is enough)

1. Run [`notebooks/setup.sql`](notebooks/setup.sql) in the SQL editor. It creates `workspace.datacapy` with the
   `photos` Volume and the `moments` and `recalls` tables (the app also creates them on first start if they're missing).
2. Check **Serving** for pay-per-token `databricks-*` chat models, including one that accepts images.
   `http://localhost:8000/api/health` lists the endpoints Capy picked.
3. Optional: create the Genie space "Capy" with `python -m genie.create_space` (it uses the Genie API to add both tables,
   instructions, sample questions and example SQL), or by hand with [`genie/README.md`](genie/README.md). Then set
   `DATACAPY_GENIE_SPACE_ID`.
4. Optional: in a Git folder of this repo, run [`notebooks/caption_volume.py`](notebooks/caption_volume.py) as a
   Lakeflow Job to caption photos dropped into the Volume.

Traces appear in the `/Shared/datacapy` MLflow experiment.

### Deploy as a Databricks App

**Quickest:** with `.env` set up as above (host, token, warehouse ID, and the Genie space ID from step 3), run:

```bash
python deploy_app.py
```

It uses the Databricks SDK, so no CLI is needed. It creates the app `datacapy` with the resources `app.yaml` reads
(the SQL warehouse, the Genie space, a text and a vision model endpoint, and the MLflow experiment for traces), grants
the app's service principal access to the schema and the Volume, uploads only the app's own files (never `.env`),
deploys, and prints the app's URL. Run it again to redeploy after a change.

**By hand**, with the Databricks CLI:

1. Create the app: `databricks apps create datacapy`.
2. On the app's page, add the resources listed at the top of [`app.yaml`](app.yaml): the SQL warehouse (key
   `sql-warehouse`, **Can use**), the Genie space (`genie-space`, **Can run**), a text and a vision model endpoint
   (`text-model` and `vision-model`, **Can query**), and the `/Shared/datacapy` MLflow experiment (`experiment`,
   **Can edit**).
3. Grant the app's service principal access to the data (its application ID is on the app's page):
   ```sql
   GRANT USE CATALOG ON CATALOG workspace TO `<app-service-principal-id>`;
   GRANT USE SCHEMA, SELECT, MODIFY ON SCHEMA workspace.datacapy TO `<app-service-principal-id>`;
   GRANT READ VOLUME, WRITE VOLUME ON VOLUME workspace.datacapy.photos TO `<app-service-principal-id>`;
   ```
4. Upload the code (`sync` skips everything in `.gitignore`, so your `.env` stays local) and deploy:
   ```bash
   databricks sync . /Workspace/Users/<you>/datacapy
   databricks apps deploy datacapy --source-code-path /Workspace/Users/<you>/datacapy
   ```

On Free Edition an app stops 24 hours after it starts or deploys. Start it again from its page, or rerun
`python deploy_app.py`.

### Offline demo mode (no workspace needed)

```bash
DATACAPY_OFFLINE=1 python -m demo.seed --reset   # an illustrated sample hackathon day
DATACAPY_OFFLINE=1 python -m app.main            # open http://localhost:8000
```

Offline mode is for UI work and demos without a workspace: memories go to a local JSON file, and questions, hints and
grading come from simple rules instead of models. `demo.seed` loads four illustrated moments from a hackathon day
(kickoff talk, lunch on the roof, a locker, coffee with a new friend) with hand-written records, not model output.
To see the real thing, start the app against your workspace and run `python -m demo.feed http://localhost:8000`:
it posts the same photos and notes the way the UI does, so the vision model captions them and they land in Delta.

---

## Repo map

```
app/
  main.py        FastAPI routes, photo upload, serves the UI
  capy.py        Capy's prompts: caption, replay, ask, grade (plus offline rules)
  llm.py         Foundation Model API client, endpoint auto-pick and fallback, MLflow tracing
  dbx.py         Databricks SDK helpers: SQL warehouse, Volume files, Genie, serving endpoints
  store.py       Delta tables (or a local JSON file offline), table DDL
  voice.py       optional hosted text-to-speech (otherwise the browser reads Capy's lines)
  config.py      settings from environment variables or .env
static/          the onsen UI: plain HTML, CSS and JavaScript with an inline SVG scene, no build step
notebooks/       setup.sql and the caption_volume.py Lakeflow Job
genie/           create_space.py makes the "Capy" Genie space via the Genie API; README.md explains it
demo/            the illustrated sample day, seed.py (offline) and feed.py (live)
app.yaml         Databricks Apps config
deploy_app.py    creates and deploys the Databricks App with the SDK
```

## What's next

- **Spaced replays:** bring back the moments you needed the most hints for after 1, 3 and 7 days. The `recalls`
  table already has everything this needs.
- **Capture from the phone:** a share-sheet shortcut that drops photos straight into the Volume, where the Lakeflow
  Job captions them.
- **More senses:** short voice memos and sounds as moments, so Capy can ask "what song was playing?"
- **For families and carers:** a gentle daily replay that relatives can add photos to, designed together with people
  who live with memory loss.

## References

- Henkel, L. A. (2014). Point-and-shoot memories: The influence of taking photos on memory for a museum tour.
  *Psychological Science, 25*(2), 396–402.
- Sparrow, B., Liu, J., & Wegner, D. M. (2011). Google effects on memory: Cognitive consequences of having information
  at our fingertips. *Science, 333*(6043), 776–778.
- Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention.
  *Psychological Science, 17*(3), 249–255.
