"""Deploy DataCapy as a Databricks App, end to end, with the Databricks SDK (no CLI needed).

    python deploy_app.py

It reads the same settings as the app (.env or environment variables: DATABRICKS_HOST, DATABRICKS_TOKEN,
DATABRICKS_WAREHOUSE_ID, DATACAPY_GENIE_SPACE_ID) and:

1. creates the app "datacapy", or updates it, with the resources app.yaml reads: the SQL warehouse, the Genie
   space, a text and a vision model serving endpoint, and the MLflow experiment for traces;
2. grants the app's service principal USE CATALOG, plus USE SCHEMA, SELECT and MODIFY on the schema, and
   READ VOLUME and WRITE VOLUME on the photos Volume;
3. uploads only the app's own files (app.yaml, requirements.txt, app/, static/) to your workspace folder,
   so .env and everything else stay on your computer;
4. starts the app's compute if it is stopped, deploys, and prints the app's URL.

Run it again to redeploy after a change. On Free Edition an app stops 24 hours after it starts or deploys;
running this again (or Start on the app's page) brings it back.
"""
import sys
import time
from datetime import timedelta
from pathlib import Path

from databricks.sdk.errors import NotFound, OperationFailed
from databricks.sdk.service.apps import (
    App,
    AppDeployment,
    AppResource,
    AppResourceExperiment,
    AppResourceExperimentExperimentPermission as ExperimentPermission,
    AppResourceGenieSpace,
    AppResourceGenieSpaceGenieSpacePermission as GeniePermission,
    AppResourceServingEndpoint,
    AppResourceServingEndpointServingEndpointPermission as EndpointPermission,
    AppResourceSqlWarehouse,
    AppResourceSqlWarehouseSqlWarehousePermission as WarehousePermission,
    ComputeState,
)
from databricks.sdk.service.workspace import ImportFormat

from app import config, dbx, llm

NAME = "datacapy"
ROOT = Path(__file__).resolve().parent
WAIT = timedelta(minutes=20)


def app_files() -> list[str]:
    """The files the app needs at runtime, and nothing else (never .env)."""
    files = ["app.yaml", "requirements.txt"]
    for folder, kinds in (("app", {".py"}), ("static", {".html", ".css", ".js", ".svg", ".png", ".ico"})):
        files += sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / folder).iterdir()
                        if p.is_file() and p.suffix in kinds)
    return files


def experiment_id(w) -> str:
    try:
        return w.experiments.get_by_name(config.MLFLOW_EXPERIMENT).experiment.experiment_id
    except NotFound:
        return w.experiments.create_experiment(name=config.MLFLOW_EXPERIMENT).experiment_id


def compute_ready(w) -> App:
    """Wait out a start or stop in progress, then start the compute if it is stopped."""
    app = w.apps.get(NAME)
    while app.compute_status and app.compute_status.state in (ComputeState.STARTING, ComputeState.STOPPING,
                                                              ComputeState.UPDATING):
        time.sleep(10)
        app = w.apps.get(NAME)
    if app.compute_status and app.compute_status.state in (ComputeState.STOPPED, ComputeState.ERROR):
        print("Starting the app's compute (a few minutes)...")
        app = w.apps.start_and_wait(NAME, timeout=WAIT)
    return app


def main() -> None:
    if not dbx.enabled():
        sys.exit("Set DATABRICKS_HOST and DATABRICKS_TOKEN (for example in .env) first.")
    if not (config.WAREHOUSE_ID and config.GENIE_SPACE_ID):
        sys.exit("Set DATABRICKS_WAREHOUSE_ID and DATACAPY_GENIE_SPACE_ID first "
                 "(python -m genie.create_space creates the Genie space and prints its ID).")
    w = dbx.client()

    # The same models the app picks when it runs locally against this workspace.
    text, vision = llm.candidates("text")[0], llm.candidates("vision")[0]
    try:
        genie_title = w.genie.get_space(config.GENIE_SPACE_ID).title or "Capy"
    except Exception:
        genie_title = "Capy"
    resources = [
        AppResource(name="sql-warehouse", sql_warehouse=AppResourceSqlWarehouse(
            id=config.WAREHOUSE_ID, permission=WarehousePermission.CAN_USE)),
        AppResource(name="genie-space", genie_space=AppResourceGenieSpace(
            name=genie_title, space_id=config.GENIE_SPACE_ID, permission=GeniePermission.CAN_RUN)),
        AppResource(name="text-model", serving_endpoint=AppResourceServingEndpoint(
            name=text, permission=EndpointPermission.CAN_QUERY)),
        AppResource(name="vision-model", serving_endpoint=AppResourceServingEndpoint(
            name=vision, permission=EndpointPermission.CAN_QUERY)),
        AppResource(name="experiment", experiment=AppResourceExperiment(
            experiment_id=experiment_id(w), permission=ExperimentPermission.CAN_EDIT)),
    ]
    spec = App(name=NAME, resources=resources,
               description="DataCapy: remember your day yourself. Capy gives hints, not answers.")

    # 1. The app and its resources
    try:
        w.apps.get(NAME)
        w.apps.update(name=NAME, app=spec)
        print(f"Updated app '{NAME}': text model {text}, vision model {vision}")
    except NotFound:
        print(f"Creating app '{NAME}' (its compute takes a few minutes to start)...")
        w.apps.create_and_wait(app=spec, timeout=WAIT)
        print(f"Created app '{NAME}': text model {text}, vision model {vision}")
    app = compute_ready(w)

    # 2. Data access for the app's service principal
    sp, schema = app.service_principal_client_id, f"{config.CATALOG}.{config.SCHEMA}"
    for grant in (f"GRANT USE CATALOG ON CATALOG {config.CATALOG} TO `{sp}`",
                  f"GRANT USE SCHEMA, SELECT, MODIFY ON SCHEMA {schema} TO `{sp}`",
                  f"GRANT READ VOLUME, WRITE VOLUME ON VOLUME {schema}.{config.VOLUME} TO `{sp}`"):
        try:
            dbx.sql(grant)
        except Exception as e:
            print(f"  Could not run: {grant}\n    {str(e)[:300]}")
    print(f"Granted the app's service principal access to {schema}")

    # 3. The app's own files
    dest = f"/Workspace/Users/{w.current_user.me().user_name}/{NAME}"
    files = app_files()
    for f in files:
        target = f"{dest}/{f}"
        w.workspace.mkdirs(target.rsplit("/", 1)[0])
        w.workspace.upload(target, (ROOT / f).read_bytes(), format=ImportFormat.AUTO, overwrite=True)
    print(f"Uploaded {len(files)} files to {dest}")

    # 4. Deploy
    print("Deploying (installing requirements takes a few minutes)...")
    try:
        dep = w.apps.deploy_and_wait(app_name=NAME, app_deployment=AppDeployment(source_code_path=dest), timeout=WAIT)
        print("Deployment:", dep.status.state.value if dep.status and dep.status.state else "?",
              (dep.status.message or "") if dep.status else "")
    except OperationFailed as e:
        app = w.apps.get(NAME)
        sys.exit(f"Deployment failed: {e}\nThe app's logs are at {app.url}/logz")
    app = w.apps.get(NAME)
    state = app.app_status.state.value if app.app_status and app.app_status.state else "?"
    print(f"App status: {state}. Open it at {app.url}")


if __name__ == "__main__":
    main()
