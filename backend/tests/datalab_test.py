"""Data Lab tests (phase 0): cloud connections, roles, plan limits, secrets, verify with a
simulated AWS (botocore Stubber), and the credential-broker boundary. No network, no AWS account.

Run: python backend/tests/datalab_test.py   (or ./run.sh test)
"""
import os, sys, tempfile, uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["ANTHROPIC_API_KEY"] = "test"
os.environ["AUTH_REQUIRED"] = "false"
os.environ["DATABASE_URL"] = os.environ.get("SMOKE_DATABASE_URL", "")
os.environ.pop("AUTH_SECRET", None)
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["LAB_REGIONS"] = "eu-west-3,eu-west-1"
os.environ["LAB_AWS_PLATFORM_ACCOUNT_ID"] = "999988887777"
os.environ["LAB_AWS_TEMPLATE_URL"] = "https://agentbi-public.s3.eu-west-3.amazonaws.com/connect/aws-byo.yaml"
for k in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"):
    os.environ.pop(k, None)
BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import boto3
from botocore.stub import Stubber
from fastapi.testclient import TestClient

STEP = 0


def step(name):
    global STEP
    STEP += 1
    print(f"[{STEP}] {name}")


from main import app  # noqa: E402
import db  # noqa: E402
from datalab import broker  # noqa: E402

c = TestClient(app, raise_server_exceptions=False)
PW = "Str0ng!pass"
RESPONSES = []  # every lab response body, to prove secrets never leak


def signup(email):
    r = c.post("/api/auth/signup", json={"email": email, "password": PW})
    assert r.status_code == 200, r.text
    return r.json()


def H(tok, ws=None):
    h = {"Authorization": f"Bearer {tok}", "X-Client-Id": "c" * 32}
    if ws:
        h["X-Workspace-Id"] = ws
    return h


def lab(method, path, tok, ws=None, **kw):
    r = c.request(method, f"/api/lab{path}", headers=H(tok, ws), **kw)
    RESPONSES.append((path, r.text))
    return r


def set_role(ws, user_id, role):
    with db.engine.begin() as conn:
        conn.execute(db.workspace_members.update().where(db.workspace_members.c.workspace_id == ws,
                                                         db.workspace_members.c.user_id == user_id).values(role=role))


def set_plan(ws, plan):
    with db.engine.begin() as conn:
        conn.execute(db.workspaces.update().where(db.workspaces.c.id == ws).values(plan=plan))


# ---------------------------------------------------------------------------
# Simulated AWS: every boto3 client the broker asks for is a real botocore client with a Stubber.
class FakeAWS:
    def __init__(self):
        self.mode = "ok"        # ok | deny_assume | deny_s3 | no_platform_creds
        self.assume_calls = []  # params of each AssumeRole call
        self.clients = []       # (service, credentials used)
        self._stubs = []

    def __call__(self, service, region, creds):
        self.clients.append((service, creds))
        if service == "sts" and self.mode == "no_platform_creds":
            from botocore.exceptions import NoCredentialsError
            raise NoCredentialsError()
        keys = creds or {"AccessKeyId": "AKIAPLATFORM000000", "SecretAccessKey": "platform", "SessionToken": "p"}
        cl = boto3.client(service, region_name=region, aws_access_key_id=keys["AccessKeyId"],
                          aws_secret_access_key=keys["SecretAccessKey"], aws_session_token=keys["SessionToken"])
        st = Stubber(cl)
        if service == "sts":
            cl.meta.events.register("provide-client-params.sts.AssumeRole",
                                    lambda params, **_: self.assume_calls.append(dict(params)))
            if self.mode == "deny_assume":
                st.add_client_error("assume_role", "AccessDenied", "not authorized", 403)
            else:
                st.add_response("assume_role", {"Credentials": {
                    "AccessKeyId": "ASIATEMPORARY00001", "SecretAccessKey": "temp-secret", "SessionToken": "temp-token",
                    "Expiration": datetime.now(timezone.utc) + timedelta(minutes=15)}})
        elif service == "s3":
            if self.mode == "deny_s3":
                st.add_client_error("list_buckets", "AccessDenied", "denied", 403)
            else:
                st.add_response("list_buckets", {"Buckets": [{"Name": "acme-raw-exports"}, {"Name": "acme-curated"}],
                                                  "Owner": {"ID": "x"}})
        elif service == "glue":
            st.add_response("get_databases", {"DatabaseList": [{"Name": "sales_raw"}]}, {"MaxResults": 100})
        st.activate()
        self._stubs.append(st)
        return cl


aws = FakeAWS()
broker.CLIENT_FACTORY = aws

ACCOUNT = "111122223333"
CONN = {"name": "Acme production", "account_id": ACCOUNT, "region": "eu-west-3",
        "read_role_arn": f"arn:aws:iam::{ACCOUNT}:role/AgentBIRead",
        "deploy_role_arn": f"arn:aws:iam::{ACCOUNT}:role/AgentBIDeploy"}

# ---------------------------------------------------------------------------
step("setup: owner, editor and viewer in a team workspace")
alice, bob, carol, mallory = (signup(f"{n}-{uuid.uuid4().hex[:6]}@example.com") for n in ("alice", "bob", "carol", "mallory"))
A, B, C, M = (u["access_token"] for u in (alice, bob, carol, mallory))
personal_a = c.get("/api/workspaces", headers=H(A)).json()["workspaces"][0]["id"]
TEAM = c.post("/api/workspaces", json={"name": "Acme data"}, headers=H(A)).json()["id"]
set_plan(TEAM, "agency")
for user, role in ((bob, "editor"), (carol, "viewer")):
    link = c.post("/api/workspaces/current/invitations", json={"role": "viewer"}, headers=H(A, TEAM)).json()["link"]
    assert c.post("/api/invitations/accept", json={"token": link.split("invite=")[1]}, headers=H(user["access_token"])).status_code == 200
    set_role(TEAM, user["user"]["id"], role)
set_plan(TEAM, "pro")
with db.engine.connect() as conn:
    tables = set(db.inspect(db.engine).get_table_names())
assert {"lab_cloud_connections", "lab_blueprint_versions", "lab_runs", "lab_prices", "lab_workspace_settings"} <= tables

step("providers: AWS available, Google Cloud and Azure listed as coming")
r = lab("GET", "/providers", C, TEAM)
assert r.status_code == 200, r.text
by_id = {p["id"]: p for p in r.json()["providers"]}
assert by_id["aws"]["available"] and not by_id["gcp"]["available"] and not by_id["azure"]["available"]
assert r.json()["regions"] == ["eu-west-3", "eu-west-1"]
assert c.get("/api/lab/providers").status_code == 401, "signed-in users only"

step("plan limits: free has no cloud connections, pro has one")
assert lab("POST", "/connections", A, personal_a, json=CONN).status_code == 402
r = lab("POST", "/connections", A, TEAM, json=CONN)
assert r.status_code == 200, r.text
CID = r.json()["id"]
assert r.json()["status"] == "pending" and r.json()["account_ref"] == ACCOUNT
other = {**CONN, "account_id": "210987654321", "read_role_arn": "arn:aws:iam::210987654321:role/AgentBIRead",
         "deploy_role_arn": "arn:aws:iam::210987654321:role/AgentBIDeploy"}
assert lab("POST", "/connections", A, TEAM, json=other).status_code == 402
set_plan(TEAM, "agency")
assert lab("POST", "/connections", A, TEAM, json=CONN).status_code == 409, "same account twice"
r = lab("POST", "/connections", B, TEAM, json=other)  # editors may connect
assert r.status_code == 200, r.text
CID2 = r.json()["id"]

step("validation: AWS only, byo only, allowed regions, role ARNs in the same account")
for bad, word in (({"provider": "gcp"}, "Google Cloud"), ({"mode": "managed"}, "Managed"),
                  ({"region": "us-east-1"}, "eu-west-3"), ({"account_id": "1234"}, "12-digit"),
                  ({"read_role_arn": "arn:aws:iam::000000000000:role/AgentBIRead"}, "belongs to account"),
                  ({"deploy_role_arn": "not-an-arn"}, "deploy role ARN")):
    r = lab("POST", "/connections", A, TEAM, json={**CONN, **bad})
    assert r.status_code == 422 and word in r.json()["detail"], (bad, r.text)

step("roles: viewers read, editors write")
assert lab("GET", "/connections", C, TEAM).status_code == 200
assert lab("POST", "/connections", C, TEAM, json=other).status_code == 403
assert lab("POST", f"/connections/{CID}/verify", C, TEAM).status_code == 403
assert lab("DELETE", f"/connections/{CID}", C, TEAM).status_code == 403

step("isolation: another workspace cannot see or touch the connection")
assert lab("GET", "/connections", M).json()["connections"] == []
assert lab("POST", f"/connections/{CID}/verify", M).status_code == 404
assert lab("DELETE", f"/connections/{CID}", M).status_code == 404
assert lab("POST", f"/connections/{CID}/verify", A, personal_a).status_code == 404

step("verify: assumes the read role with this workspace's ExternalId, short session, read-only policy")
r = lab("POST", f"/connections/{CID}/verify", B, TEAM)
assert r.status_code == 200, r.text
v = r.json()
assert v["ok"] and v["buckets"] == 2 and v["databases"] == 1 and v["connection"]["status"] == "connected", v
assert v["connection"]["last_verified_at"] and v["connection"]["last_check"] == {"buckets": 2, "databases": 1}
call = aws.assume_calls[-1]
assert call["RoleArn"] == CONN["read_role_arn"] and call["DurationSeconds"] <= 3600
assert call["ExternalId"].startswith("agentbi-") and len(call["ExternalId"]) >= 40
assert '"s3:ListAllMyBuckets"' in call["Policy"] and "Put" not in call["Policy"] and "Delete" not in call["Policy"]
assert {"Key": "agentbi:workspace", "Value": TEAM} in call["Tags"]
sts_creds = [cr for s, cr in aws.clients if s == "sts"]
used = {s: cr for s, cr in aws.clients if s in ("s3", "glue")}
assert all(cr is None for cr in sts_creds), "STS is called with the platform's own credentials"
assert used["s3"]["AccessKeyId"] == used["glue"]["AccessKeyId"] == "ASIATEMPORARY00001", "S3/Glue use the assumed role"
EXT_TEAM = call["ExternalId"]
lab("POST", f"/connections/{CID2}/verify", B, TEAM)
assert aws.assume_calls[-1]["ExternalId"] == EXT_TEAM, "one ExternalId per workspace"
try:
    broker.assume_role(role_arn=CONN["read_role_arn"], external_id="x", region="eu-west-3", workspace_id=TEAM,
                       purpose="t", session_policy={}, duration_seconds=7200)
    raise AssertionError("sessions longer than one hour must be refused")
except ValueError:
    pass

step("verify failures: role not assumable, permission missing, platform without credentials")
aws.mode = "deny_assume"
v = lab("POST", f"/connections/{CID}/verify", A, TEAM).json()
assert not v["ok"] and v["connection"]["status"] == "error" and "ExternalId" in v["error"], v
aws.mode = "deny_s3"
v = lab("POST", f"/connections/{CID}/verify", A, TEAM).json()
assert not v["ok"] and "s3:ListAllMyBuckets" in v["error"] and v["connection"]["last_error"] == v["error"], v
aws.mode = "no_platform_creds"
r = lab("POST", f"/connections/{CID}/verify", A, TEAM)
assert r.status_code == 503 and "platform" in r.json()["detail"], r.text
assert lab("GET", "/connections", A, TEAM).json()["connections"][0]["last_error"] == v["error"], "status unchanged by a platform error"
aws.mode = "ok"
assert lab("POST", f"/connections/{CID}/verify", A, TEAM).json()["ok"]

step("secrets: auth_config encrypted at rest and never returned")
with db.engine.connect() as conn:
    stored = [r[0] for r in conn.execute(db.text("SELECT auth_config FROM lab_cloud_connections"))]
    ws_ext = [r[0] for r in conn.execute(db.text("SELECT aws_external_id FROM lab_workspace_settings"))]
assert stored and all("AgentBIRead" not in s and EXT_TEAM not in s for s in stored)
assert ws_ext and all(EXT_TEAM not in s for s in ws_ext)
real_arns = [CONN["read_role_arn"], CONN["deploy_role_arn"], other["read_role_arn"], other["deploy_role_arn"]]
for path, body in RESPONSES:
    assert "auth_config" not in body and EXT_TEAM not in body, (path, body[:200])
    assert not any(a in body for a in real_arns), (path, body[:200])

step("audit: connection create, verify and delete are recorded")
assert lab("DELETE", f"/connections/{CID2}", B, TEAM).json() == {"deleted": True}
assert lab("DELETE", f"/connections/{CID2}", B, TEAM).status_code == 404
entries = c.get("/api/workspaces/current/audit", headers=H(A, TEAM)).json()["entries"]
actions = {e["action"] for e in entries}
assert {"lab.connection.create", "lab.connection.verify", "lab.connection.delete"} <= actions, actions
assert len(lab("GET", "/connections", A, TEAM).json()["connections"]) == 1

step("AWS setup: ExternalId per workspace, quick-create link, template with the workspace's values")
import yaml
from urllib.parse import parse_qs, urlparse
assert c.get("/api/lab/providers/aws/setup", headers=H(C, TEAM)).status_code == 403, "viewers do not get the ExternalId"
s1 = c.get("/api/lab/providers/aws/setup", headers=H(B, TEAM)).json()
assert s1["configured"] and s1["external_id"] == EXT_TEAM and s1["platform_account_id"] == "999988887777"
q = parse_qs(urlparse(s1["quick_create_url"]).fragment.split("?", 1)[1])
assert q["param_ExternalId"] == [EXT_TEAM] and q["param_PlatformAccountId"] == ["999988887777"]
assert q["templateURL"] == [os.environ["LAB_AWS_TEMPLATE_URL"]] and s1["quick_create_url"].startswith("https://eu-west-3.console.aws.amazon.com/")
s_personal = c.get("/api/lab/providers/aws/setup", headers=H(A, personal_a)).json()
assert s_personal["external_id"] != EXT_TEAM, "each workspace has its own ExternalId"
assert c.get("/api/lab/providers/aws/setup", headers=H(B, TEAM)).json()["external_id"] == EXT_TEAM, "stable"
r = c.get("/api/lab/providers/aws/template", headers=H(B, TEAM))
assert r.status_code == 200 and "attachment" in r.headers["content-disposition"], r.text


class CfnLoader(yaml.SafeLoader):
    pass


CfnLoader.add_multi_constructor("!", lambda loader, suffix, node: {
    suffix: (loader.construct_scalar(node) if isinstance(node, yaml.ScalarNode) else
             loader.construct_sequence(node) if isinstance(node, yaml.SequenceNode) else loader.construct_mapping(node))})
tpl = yaml.load(r.text, Loader=CfnLoader)
assert tpl["Parameters"]["ExternalId"]["Default"] == EXT_TEAM
assert tpl["Parameters"]["PlatformAccountId"]["Default"] == "999988887777"
for role in ("AgentBIRead", "AgentBIDeploy"):
    props = tpl["Resources"][role]["Properties"]
    trust = props["AssumeRolePolicyDocument"]["Statement"][0]
    assert props["RoleName"] == role and props["MaxSessionDuration"] <= 3600
    assert set(trust["Action"]) == {"sts:AssumeRole", "sts:TagSession"}, "session tags need sts:TagSession"
    assert trust["Condition"]["StringEquals"]["sts:ExternalId"] == {"Ref": "ExternalId"}
    assert "PlatformAccountId" in trust["Principal"]["AWS"]["Sub"]
read_actions = {a for st in tpl["Resources"]["AgentBIRead"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
                for a in ([st["Action"]] if isinstance(st["Action"], str) else st["Action"])}
assert {"s3:ListAllMyBuckets", "glue:GetDatabases"} <= read_actions
assert not any(a.startswith(("iam:", "s3:Delete", "glue:Create", "glue:Delete")) for a in read_actions)
deploy = {st["Sid"]: st for st in tpl["Resources"]["AgentBIDeploy"]["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]}
assert deploy["CreateRolesOnlyWithBoundary"]["Condition"]["StringEquals"]["iam:PermissionsBoundary"] == {"Ref": "AgentBIBoundary"}
assert deploy["NeverRemoveTheBoundary"]["Effect"] == "Deny"
assert set(tpl["Outputs"]) >= {"AccountId", "ReadRoleArn", "DeployRoleArn"}
assert "agentbi:default" not in r.text
os.environ["LAB_AWS_PLATFORM_ACCOUNT_ID"] = ""
import config  # noqa: E402
object.__setattr__(config.settings, "lab_aws_platform_account_id", "")
r = c.get("/api/lab/providers/aws/setup", headers=H(B, TEAM)).json()
assert not r["configured"] and r["quick_create_url"] is None and r["external_id"] == EXT_TEAM
assert c.get("/api/lab/providers/aws/template", headers=H(B, TEAM)).status_code == 503
object.__setattr__(config.settings, "lab_aws_platform_account_id", "999988887777")

step("broker boundary: only broker.py builds AWS clients or calls STS")
for py in (BACKEND / "datalab").rglob("*.py"):
    if py.name == "broker.py":
        continue
    src = py.read_text()
    assert "boto3" not in src and "assume_role(" not in src.replace("broker.assume_role(", ""), py
    assert "CLIENT_FACTORY" not in src and "_creds" not in src, py
tools = BACKEND / "datalab" / "tools.py"
assert not tools.exists() or "broker" not in tools.read_text(), "the agent's tools must not reach the broker"

print("DATALAB OK")
