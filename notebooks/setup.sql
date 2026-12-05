-- DataCapy: Unity Catalog setup. Run once in the SQL editor (or a notebook) on your SQL warehouse.
-- Creates the schema, the photo Volume, and the two Delta tables the app and the Genie space use.
-- Kept in sync with app/store.py setup_sql(); the app also runs this itself if the tables are missing.
-- Free Edition ships a catalog called `workspace`; change it here and in DATACAPY_CATALOG if you use another.

CREATE SCHEMA IF NOT EXISTS workspace.datacapy COMMENT 'DataCapy: memories of my day';

CREATE VOLUME IF NOT EXISTS workspace.datacapy.photos COMMENT 'Photos fed to Capy';

CREATE TABLE IF NOT EXISTS workspace.datacapy.moments (
  id STRING COMMENT 'Moment id',
  happened_at TIMESTAMP COMMENT 'When it happened, in local wall-clock time',
  image_path STRING COMMENT 'Photo location in the Unity Catalog volume',
  caption STRING COMMENT 'One-sentence description of the moment',
  people STRING COMMENT 'Who was there: names if known, otherwise short descriptions',
  place STRING COMMENT 'Where it happened',
  objects STRING COMMENT 'Notable objects, comma-separated',
  details STRING COMMENT 'Quizzable details: visible text, numbers, colors, food, what was on screen',
  note STRING COMMENT 'Note the user typed or said',
  created_at TIMESTAMP COMMENT 'When Capy stored it'
) COMMENT 'One row per moment of the user''s day, captioned by a vision model';

CREATE TABLE IF NOT EXISTS workspace.datacapy.recalls (
  id STRING COMMENT 'Recall attempt id',
  moment_id STRING COMMENT 'The moment being recalled (moments.id)',
  question STRING COMMENT 'What Capy asked',
  answer STRING COMMENT 'The true answer',
  attempt STRING COMMENT 'What the user answered',
  hints_used INT COMMENT 'Hints used before answering, 0 to 3',
  correct BOOLEAN COMMENT 'True when the user recalled it; each one is a yuzu in the onsen',
  mode STRING COMMENT 'replay (evening quiz) or ask (hint-first search)',
  recalled_at TIMESTAMP COMMENT 'When, in local wall-clock time'
) COMMENT 'Every recall attempt the user made with Capy';
