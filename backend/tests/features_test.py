"""Tests for the platform features: teams, history, GDPR, live data, sharing, billing,
AI helpers, schedules, alerts, exports and SSO. Claude, Stripe, SaaS APIs and the
identity providers are all simulated: no API key, no network, no cost.

Run: python backend/tests/features_test.py   (or ./run.sh test)
"""
import hashlib, hmac, io, json, os, sys, tempfile, time, uuid, zipfile
from pathlib import Path

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["ANTHROPIC_API_KEY"] = "test"
os.environ["AUTH_REQUIRED"] = "false"
os.environ["DATABASE_URL"] = os.environ.get("SMOKE_DATABASE_URL", "")
os.environ.pop("AUTH_SECRET", None)
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["SMTP_HOST"] = ""
os.environ["STRIPE_SECRET_KEY"] = "sk_test_dummy"
os.environ["STRIPE_WEBHOOK_SECRET"] = "whsec_test"
os.environ["STRIPE_PRICE_PRO"] = "price_pro"
os.environ["STRIPE_PRICE_AGENCY"] = "price_agency"
os.environ["GOOGLE_CLIENT_ID"] = "google-client"
os.environ["GOOGLE_CLIENT_SECRET"] = "google-secret"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np, pandas as pd
from fastapi.testclient import TestClient

STEP = 0


def step(name):
    global STEP
    STEP += 1
    print(f"[{STEP}] {name}")


from main import app  # noqa: E402
import db  # noqa: E402

c = TestClient(app, raise_server_exceptions=False)
PW = "Str0ng!pass"


def signup(email):
    r = c.post("/api/auth/signup", json={"email": email, "password": PW})
    assert r.status_code == 200, r.text
    return r.json()


def H(tok, ws=None, client="c" * 32):
    h = {"Authorization": f"Bearer {tok}", "X-Client-Id": client}
    if ws:
        h["X-Workspace-Id"] = ws
    return h


rng = np.random.default_rng(3)
n = 400
sales = pd.DataFrame({
    "order_date": pd.date_range("2024-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
    "region": rng.choice(["North", "South", "East", "West"], n),
    "revenue": rng.gamma(2, 500, n).round(2),
    "units": rng.integers(1, 20, n),
})
CSV = sales.to_csv(index=False).encode()

# ---------------------------------------------------------------------------
step("teams: personal workspace, team workspace, invitations, roles")
alice = signup(f"alice-{uuid.uuid4().hex[:6]}@example.com")
bob = signup(f"bob-{uuid.uuid4().hex[:6]}@example.com")
A, B = alice["access_token"], bob["access_token"]
ws = c.get("/api/workspaces", headers=H(A)).json()["workspaces"]
assert len(ws) == 1 and ws[0]["personal"] and ws[0]["role"] == "owner" and ws[0]["plan"] == "free"
personal_a = ws[0]["id"]
team = c.post("/api/workspaces", json={"name": "Acme agency"}, headers=H(A)).json()
TEAM = team["id"]
# free plan allows 1 member: inviting is refused until upgraded
r = c.post("/api/workspaces/current/invitations", json={"email": "", "role": "editor"}, headers=H(A, TEAM))
assert r.status_code == 402, r.text
with db.engine.begin() as conn:
    conn.execute(db.workspaces.update().where(db.workspaces.c.id == TEAM).values(plan="agency"))
r = c.post("/api/workspaces/current/invitations", json={"role": "viewer"}, headers=H(A, TEAM))
assert r.status_code == 200, r.text
token = r.json()["link"].split("invite=")[1]
assert c.get("/api/projects", headers=H(B, TEAM)).status_code == 404, "not a member yet"
assert c.post("/api/invitations/accept", json={"token": token}, headers=H(B)).json()["role"] == "viewer"
assert c.post("/api/invitations/accept", json={"token": token}, headers=H(B)).status_code == 404, "single use"
members = c.get("/api/workspaces/current/members", headers=H(A, TEAM)).json()["members"]
assert len(members) == 2
bob_id = bob["user"]["id"]

# ---------------------------------------------------------------------------
step("projects: viewer is read-only, editor can save; snapshot reopens data")
up = c.post("/api/upload", files={"file": ("sales.csv", CSV, "text/csv")}, headers=H(A)).json()
sid = up["session_id"]
state = {"steps": [{"id": "upload", "status": "completed"}], "dashboards": {}}
r = c.post("/api/projects", json={"name": "Sales", "state": state, "session_id": sid}, headers=H(A, TEAM))
assert r.status_code == 200 and r.json()["has_snapshot"], r.text
PID = r.json()["id"]
assert c.put(f"/api/projects/{PID}", json={"name": "x"}, headers=H(B, TEAM)).status_code == 403
assert c.get(f"/api/projects/{PID}", headers=H(B, TEAM)).status_code == 200
assert c.get(f"/api/projects/{PID}", headers=H(B)).status_code == 404, "not in bob's personal workspace"
c.put(f"/api/workspaces/current/members/{bob_id}", json={"role": "editor"}, headers=H(A, TEAM))
assert c.put(f"/api/projects/{PID}", json={"name": "Sales 2024", "state": {**state, "v": 2}}, headers=H(B, TEAM)).status_code == 200
opened = c.post(f"/api/projects/{PID}/session", headers=H(B, TEAM)).json()
assert opened["tables"]["__main__"]["shape"] == [n, 4]
assert c.post("/api/data-meta", json={"session_id": opened["session_id"]}, headers=H(B, TEAM)).status_code == 200

step("version history and restore")
vers = c.get(f"/api/projects/{PID}/versions", headers=H(A, TEAM)).json()["versions"]
assert len(vers) == 1 and vers[0]["name"] == "Sales"
r = c.post(f"/api/projects/{PID}/versions/{vers[0]['id']}/restore", headers=H(A, TEAM))
assert r.status_code == 200 and r.json()["name"] == "Sales"
assert len(c.get(f"/api/projects/{PID}/versions", headers=H(A, TEAM)).json()["versions"]) == 2

step("audit log (owners only)")
entries = c.get("/api/workspaces/current/audit", headers=H(A, TEAM)).json()["entries"]
actions = {e["action"] for e in entries}
assert {"workspace.create", "member.invite", "member.join", "project.create", "project.restore"} <= actions, actions
assert c.get("/api/workspaces/current/audit", headers=H(B, TEAM)).status_code == 403

step("roles: last owner can't leave; branding needs the plan")
assert c.delete(f"/api/workspaces/current/members/{alice['user']['id']}", headers=H(A, TEAM)).status_code == 400
assert c.put("/api/workspaces/current", json={"brand_accent": "#ff0000"}, headers=H(A, personal_a)).status_code == 402
r = c.put("/api/workspaces/current", json={"brand_name": "Acme", "brand_accent": "#ff0000"}, headers=H(A, TEAM))
assert r.status_code == 200 and r.json()["brand"]["accent"] == "#ff0000"

# ---------------------------------------------------------------------------
step("data sources: simulated Stripe + file link, credentials encrypted, refresh")
import httpx
from services import connectors, scheduler

STRIPE_ROWS = [{"id": f"ch_{i}", "object": "charge", "amount": 1000 + i * 10, "currency": "eur",
                "status": "succeeded", "created": 1_700_000_000 + i * 86400, "livemode": False} for i in range(60)]
calls = {"stripe": 0}


def fake_api(request: httpx.Request) -> httpx.Response:
    host = request.url.host
    if host == "api.stripe.com":
        assert request.headers["authorization"].startswith("Basic ")
        calls["stripe"] += 1
        return httpx.Response(200, json={"data": STRIPE_ROWS[: 20 + calls["stripe"] * 5], "has_more": False})
    if host == "files.example.com":
        return httpx.Response(200, content=CSV, headers={"content-type": "text/csv"})
    if host == "redirect.example.com":
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})
    if host == "docs.google.com" and request.url.path.startswith("/spreadsheets/d/XLSXFILE/export"):
        # An Excel file uploaded to Drive: Google refuses the CSV export, the .xlsx export works
        # and arrives through a redirect, as on the real service.
        if request.url.params.get("format") == "csv":
            return httpx.Response(400, text="<html>Bad request</html>", headers={"content-type": "text/html"})
        return httpx.Response(307, headers={"location": "https://doc-0s-sheets.googleusercontent.com/export/xyz"})
    if host == "doc-0s-sheets.googleusercontent.com":
        return httpx.Response(200, content=XLSX, headers={"content-type": "application/octet-stream"})
    return httpx.Response(404)


_xbuf = io.BytesIO()
sales.to_excel(_xbuf, index=False)
XLSX = _xbuf.getvalue()


connectors.TRANSPORT = httpx.MockTransport(fake_api)
REAL_HOST_CHECK = connectors.check_public_host
connectors.check_public_host = lambda host: None  # no DNS in tests
cat = c.get("/api/connectors").json()["connectors"]
assert {x["kind"] for x in cat} >= {"sql", "url", "stripe", "shopify", "hubspot", "ga4", "bigquery", "snowflake"}
r = c.post("/api/data-sources", json={"name": "Stripe", "kind": "stripe", "secrets": {"api_key": "rk_test_secret123"},
                                       "options": {"resource": "charges"}, "schedule": "hourly"}, headers=H(A, TEAM))
assert r.status_code == 200, r.text
SRC = r.json()["id"]
assert r.json()["preview"]["rows"] == 25 and "rk_test" not in r.text
with db.engine.connect() as conn:
    stored = conn.execute(db.data_sources.select()).mappings().first()["config"]
assert "rk_test_secret123" not in stored, "credentials are encrypted at rest"
listed = c.get("/api/data-sources", headers=H(B, TEAM)).json()["data_sources"]
assert listed[0]["secret_fields"] == ["api_key"] and "rk_test" not in json.dumps(listed)
# free plan: hourly refresh refused
assert c.post("/api/data-sources", json={"name": "x", "kind": "stripe", "secrets": {"api_key": "k"},
              "options": {"resource": "charges"}, "schedule": "hourly"}, headers=H(A, personal_a)).status_code == 402
# redirect to cloud metadata is refused (the real host check runs on the redirect target)
connectors.check_public_host = REAL_HOST_CHECK
r = c.post("/api/data-sources/test", json={"kind": "url", "options": {"url": "https://redirect.example.com/a.csv"}},
           headers=H(A, TEAM))
assert r.status_code in (400, 403), r.text
r = c.post("/api/data-sources/test", json={"kind": "url", "options": {"url": "http://files.example.com/a.csv"}},
           headers=H(A, TEAM))
assert r.status_code == 400 and "https" in r.text
connectors.check_public_host = lambda host: None
r = c.post("/api/data-sources/test", json={"kind": "url", "options": {"url": "https://files.example.com/sales.csv"}},
           headers=H(A, TEAM))
assert r.status_code == 200 and r.json()["rows"] == n, r.text
# Google: Excel file opened in Sheets (rtpof=true), and the same link without the hint
for link in ("https://docs.google.com/spreadsheets/d/XLSXFILE/edit?usp=sharing&rtpof=true&sd=true",
             "https://docs.google.com/spreadsheets/d/XLSXFILE/edit#gid=0"):
    r = c.post("/api/data-sources/test", json={"kind": "url", "options": {"url": link}}, headers=H(A, TEAM))
    assert r.status_code == 200 and r.json()["rows"] == n and "revenue" in r.json()["columns"], (link, r.text)
# Excel formulas without stored results (script-made files, Google's export of uploaded Excel) are computed
import openpyxl
from services.data_processor import DataProcessor
_wb = openpyxl.Workbook(); _ws = _wb.active
_ws.append(["qty", "price", "disc", "gross", "net", "margin", "label", "safe", "total", "odd", "cost"])
_ws.append([4, 36, 0.1, "=A2*B2", "=D2*(1-C2)", "=IF(D2>0, E2/D2, 0)", '=UPPER("a")&"-"&A2', "=IFERROR(A2/0, -1)",
            "=SUM(A2:B2)+ROUND(2.5,0)+10%", "=XLOOKUP(A2,A:A,B:B)", "=B2/0"])
_ws["A3"] = "Total"; _ws["B3"] = "=SUM(B2:B2)"
_buf = io.BytesIO(); _wb.save(_buf)
fx = DataProcessor.load_from_bytes(_buf.getvalue(), "xlsx")
row = fx.iloc[0]
assert (row["gross"], row["net"], round(row["margin"], 6), row["label"], row["safe"]) == (144, 129.6, 0.9, "A-4", -1), row.to_dict()
assert abs(row["total"] - 43.1) < 1e-9 and fx.iloc[1]["price"] == 36, fx.to_dict()
assert pd.isna(row["odd"]) and pd.isna(row["cost"]), "unsupported functions and #DIV/0! stay empty"
assert connectors.download_candidates("https://drive.google.com/file/d/AbC_1/view?usp=sharing") == [
    "https://drive.google.com/uc?export=download&id=AbC_1"]
assert connectors.sheet_export_url("https://docs.google.com/spreadsheets/d/S1/edit#gid=42").endswith("format=csv&gid=42")

loaded = c.post(f"/api/data-sources/{SRC}/load", headers=H(A, TEAM)).json()
assert loaded["shape"][0] == 30 and "amount" in loaded["columns"]
kpi = {"id": "rev", "type": "kpi", "title": "Revenue", "metrics": [{"column": "amount", "agg": "sum", "label": "Revenue"}]}
dash = c.post("/api/compute-charts", json={"session_id": loaded["session_id"], "charts": [kpi]}, headers=H(A, TEAM)).json()
before = dash["charts"][0]["data"]["value"]
state = {"steps": [], "dashboards": {"default": {"charts": dash["charts"], "insights": []}}}
r = c.post("/api/projects", json={"name": "Stripe revenue", "state": state, "session_id": loaded["session_id"],
                                  "data_source_id": SRC}, headers=H(A, TEAM))
LIVE = r.json()["id"]
r = c.post(f"/api/projects/{LIVE}/refresh", headers=H(B, TEAM))
assert r.status_code == 200, r.text
after = r.json()["state"]["dashboards"]["default"]["charts"][0]["data"]["value"]
assert after > before, (before, after)
# scheduled refresh: make the source due, run one tick
from datetime import datetime, timedelta, timezone
with db.engine.begin() as conn:
    conn.execute(db.data_sources.update().values(next_run_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
assert scheduler.run_once()["sources"] == 1
src = c.get("/api/data-sources", headers=H(A, TEAM)).json()["data_sources"][0]
assert src["last_status"] == "ok" and src["last_rows"] == 40 and src["projects"] == 1, src
assert c.post(f"/api/data-sources/{SRC}/load", headers=H(A, personal_a)).status_code == 404, "workspace isolation"

# ---------------------------------------------------------------------------
step("client links: read-only, no raw data, expiry, revoke, guest comments")
r = c.post(f"/api/projects/{PID}/shares", json={"allow_comments": True}, headers=H(B, TEAM))
assert r.status_code == 200, r.text
share_url, share_id = r.json()["url"], r.json()["id"]
tok = share_url.rsplit("/", 1)[1]
r = c.put(f"/api/projects/{PID}", json={"state": {"steps": [], "dashboards": {"default": {"charts": dash["charts"], "insights": ["x"]}},
                                                   "dataSummary": {"secret": 1}, "fullTableData": [1]}}, headers=H(A, TEAM))
pub = c.get(f"/api/share/{tok}").json()
assert pub["name"] and pub["dashboards"]["default"]["charts"] and "dataSummary" not in json.dumps(pub)
assert pub["brand"]["name"] == "Acme" and pub["brand"]["white_label"]
assert c.post(f"/api/share/{tok}/comments", json={"author_name": "Client", "body": "Looks good", "chart_id": "rev"}).status_code == 200
c.post(f"/api/projects/{PID}/comments", json={"body": "Thanks!", "chart_id": "rev"}, headers=H(B, TEAM))
cm = c.get(f"/api/projects/{PID}/comments", headers=H(A, TEAM)).json()["comments"]
assert [x["author"].endswith("(guest)") for x in cm] == [True, False]
assert c.put(f"/api/comments/{cm[0]['id']}", json={"resolved": True}, headers=H(A, TEAM)).json()["resolved"] is True
assert c.get("/api/share/" + "x" * 32).status_code == 404
c.delete(f"/api/shares/{share_id}", headers=H(A, TEAM))
assert c.get(f"/api/share/{tok}").status_code == 404, "revoked"
r = c.post(f"/api/projects/{PID}/shares", json={"expires_days": 1}, headers=H(A, TEAM))
tok2 = r.json()["url"].rsplit("/", 1)[1]
with db.engine.begin() as conn:
    conn.execute(db.share_links.update().where(db.share_links.c.id == r.json()["id"])
                 .values(expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
assert c.get(f"/api/share/{tok2}").status_code == 404, "expired"

step("embeds: linked to project, per-viewer filtering with signed tokens")
import jwt as pyjwt
up_state = {"steps": [], "dashboards": {}}
region_chart = {"id": "by_region", "type": "bar", "title": "Revenue by region", "x": "region",
                "metrics": [{"column": "revenue", "agg": "sum", "label": "Revenue"}]}
total_kpi = {"id": "total", "type": "kpi", "title": "Revenue", "metrics": [{"column": "revenue", "agg": "sum", "label": "Revenue"}]}
r = c.post("/api/embeds", json={"title": "Client view", "charts": [region_chart, total_kpi], "project_id": PID,
                                "filter_columns": ["region"]}, headers=H(A, TEAM))
assert r.status_code == 200, r.text
EMB, FSECRET = r.json()["embed_id"], r.json()["filter_secret"]
assert c.get(f"/api/embeds/{EMB}/public").status_code == 401, "token required"
now = int(time.time())
good = pyjwt.encode({"filters": {"region": "North"}, "exp": now + 600}, FSECRET, algorithm="HS256")
data = c.get(f"/api/embeds/{EMB}/public", params={"t": good}).json()
labels = data["charts"][0]["data"]["labels"]
assert labels == ["North"], labels
north_total = round(float(sales.loc[sales.region == "North", "revenue"].sum()), 2)
assert abs(data["charts"][1]["data"]["value"] - north_total) < 0.01
assert data["insights"] == []
for bad in (pyjwt.encode({"filters": {"region": "North"}, "exp": now - 100}, FSECRET, algorithm="HS256"),
            pyjwt.encode({"filters": {"region": "North"}, "exp": now + 600}, "wrong-secret-wrong-secret-123456", algorithm="HS256"),
            pyjwt.encode({"filters": {}, "exp": now + 600}, FSECRET, algorithm="HS256"),
            pyjwt.encode({"filters": {"units": "1"}, "exp": now + 600}, FSECRET, algorithm="HS256")):
    assert c.get(f"/api/embeds/{EMB}/public", params={"t": bad}).status_code in (401, 403)
new_secret = c.post(f"/api/embeds/{EMB}/filter-secret", headers=H(A, TEAM)).json()["filter_secret"]
assert c.get(f"/api/embeds/{EMB}/public", params={"t": good}).status_code == 401, "old secret no longer valid"
# filtering needs the Agency plan
r = c.post("/api/embeds", json={"title": "x", "charts": [total_kpi], "project_id": LIVE, "filter_columns": ["status"]},
           headers=H(A, personal_a))
assert r.status_code == 404, "project from another workspace"

# ---------------------------------------------------------------------------
step("billing: simulated Stripe checkout, signed webhooks, idempotency, plan changes")
import billing
seen = []


def fake_stripe(request: httpx.Request) -> httpx.Response:
    seen.append((request.url.path, dict(httpx.QueryParams(request.content.decode()))))
    if request.url.path == "/v1/checkout/sessions":
        return httpx.Response(200, json={"id": "cs_1", "url": "https://checkout.stripe.com/c/cs_1"})
    if request.url.path == "/v1/billing_portal/sessions":
        return httpx.Response(200, json={"url": "https://billing.stripe.com/p/1"})
    return httpx.Response(404)


billing.TRANSPORT = httpx.MockTransport(fake_stripe)
assert c.get("/api/billing/plans").json()["enabled"] is True
assert c.post("/api/billing/checkout", json={"plan": "pro"}, headers=H(B, TEAM)).status_code == 403, "owners only"
r = c.post("/api/billing/checkout", json={"plan": "pro"}, headers=H(A, personal_a))
assert r.json()["url"].startswith("https://checkout.stripe.com"), r.text
form = seen[-1][1]
assert form["line_items[0][price]"] == "price_pro" and form["client_reference_id"] == personal_a


def send_event(evt, secret="whsec_test", ts=None):
    body = json.dumps(evt).encode()
    ts = ts or int(time.time())
    sig = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return c.post("/api/billing/webhook", content=body, headers={"Stripe-Signature": f"t={ts},v1={sig}",
                                                                 "Content-Type": "application/json"})


done_evt = {"id": "evt_1", "type": "checkout.session.completed",
            "data": {"object": {"client_reference_id": personal_a, "customer": "cus_1", "subscription": "sub_1",
                                "metadata": {"workspace_id": personal_a}}}}
assert send_event(done_evt, secret="whsec_wrong").status_code == 400, "bad signature refused"
assert send_event(done_evt, ts=int(time.time()) - 3600).status_code == 400, "old timestamp refused"
assert send_event(done_evt).json() == {"received": True}
assert send_event(done_evt).json()["duplicate"] is True
sub = {"id": "sub_1", "customer": "cus_1", "status": "active", "current_period_end": int(time.time()) + 30 * 86400,
       "metadata": {}, "items": {"data": [{"price": {"id": "price_agency"}}]}}
send_event({"id": "evt_2", "type": "customer.subscription.updated", "data": {"object": sub}})
mine = {w["id"]: w for w in c.get("/api/workspaces", headers=H(A)).json()["workspaces"]}[personal_a]
assert mine["plan"] == "agency" and mine["subscription_status"] == "active" and mine["limits"]["white_label"]
assert c.post("/api/billing/portal", headers=H(A, personal_a)).json()["url"].startswith("https://billing.stripe.com")
assert c.post("/api/billing/checkout", json={"plan": "pro"}, headers=H(A, personal_a)).status_code == 409
send_event({"id": "evt_3", "type": "customer.subscription.deleted", "data": {"object": {**sub, "status": "canceled"}}})
mine = {w["id"]: w for w in c.get("/api/workspaces", headers=H(A)).json()["workspaces"]}[personal_a]
assert mine["plan"] == "free"
assert c.get("/api/usage", headers=H(A, TEAM)).json()["daily_limit"] == 2000, "agency AI limit"

# ---------------------------------------------------------------------------
step("ask your data, shared metrics, templates, forecasts, what-if (Claude simulated)")
from services import bi_agent as ba
prompts = []


def fake_claude(*, system, prompt, schema, owner, effort="medium", max_tokens=16000):
    prompts.append(prompt)
    props = schema.get("properties", {})
    if "answerable" in props:
        if "weather" in prompt:
            return {"answerable": False, "reason": "There is no weather data.", "chart": {}}
        return {"answerable": True, "reason": "", "chart": {
            "id": "a1", "type": "line", "title": "Monthly revenue", "x": "order_date", "time_grain": "month",
            "metrics": [{"column": "revenue", "agg": "sum", "label": "Net revenue"}], "forecast": 3}}
    if "answer" in props:
        return {"answer": "Revenue is growing.", "follow_ups": ["By region?", "Top month?", "Forecast?"]}
    if "charts" in props:
        return {"charts": [{"id": "k", "type": "kpi", "title": "Revenue",
                            "metrics": [{"column": "revenue", "agg": "sum", "label": "Net revenue"}]}]}
    if "insights" in props:
        return {"insights": ["ok"]}
    raise AssertionError(list(props))


ba.generate_json = fake_claude
r = c.post("/api/metrics", json={"name": "Net revenue", "column": "revenue", "agg": "sum", "value_format": "currency",
                                 "currency": "EUR", "filters": [{"column": "region", "op": "neq", "value": "Test"}]},
           headers=H(A, TEAM))
assert r.status_code == 200, r.text
assert c.post("/api/metrics", json={"name": "Net revenue", "column": "revenue"}, headers=H(A, TEAM)).status_code == 409
assert c.post("/api/metrics", json={"name": "x", "column": "revenue"}, headers=H(B, TEAM)).status_code == 200  # editor
assert len(c.get("/api/metrics", headers=H(A, personal_a)).json()["metrics"]) == 0, "metrics are per workspace"
r = c.post("/api/ask", json={"session_id": sid, "question": "How is revenue trending, and next quarter?"},
           headers=H(A, TEAM))
assert r.status_code == 200, r.text
ans = r.json()
assert ans["answer"] == "Revenue is growing." and len(ans["follow_ups"]) == 3
fc = ans["chart"]["data"]["forecast"]
assert len(fc["labels"]) == 3 and fc["series"][0]["upper"][2] >= fc["series"][0]["values"][2]
assert "Net revenue" in prompts[-2] and "shared_metrics" in prompts[-2], "metrics sent to the AI"
assert c.post("/api/ask", json={"session_id": sid, "question": "what was the weather?"},
              headers=H(A, TEAM)).json()["chart"] is None
tpl = c.get("/api/templates").json()["templates"]
assert len(tpl) >= 6 and "guidance" not in tpl[0]
r = c.post("/api/templates/saas/sample", headers=H(A, TEAM))
assert r.status_code == 200 and r.json()["shape"][0] > 1000 and "mrr" in r.json()["columns"]
r2 = c.post("/api/templates/saas/sample", headers=H(A, TEAM))
assert r2.json()["sample_data"] == r.json()["sample_data"], "samples are reproducible"
c.post("/api/generate-dashboard", json={"session_id": r.json()["session_id"], "template_id": "saas"}, headers=H(A, TEAM))
assert "industry_template" in prompts[-2] and "Subscription business" in prompts[-2]
base = c.post("/api/compute-charts", json={"session_id": sid, "charts": [total_kpi]}, headers=H(A, TEAM)).json()
wf = c.post("/api/compute-charts", json={"session_id": sid, "charts": [total_kpi],
                                          "scenario": {"column": "revenue", "change_pct": 10}}, headers=H(A, TEAM)).json()
assert abs(wf["charts"][0]["data"]["value"] / base["charts"][0]["data"]["value"] - 1.1) < 1e-6
assert c.post("/api/compute-charts", json={"session_id": sid, "charts": [total_kpi],
              "scenario": {"column": "region", "change_pct": 10}}, headers=H(A, TEAM)).status_code == 400

# ---------------------------------------------------------------------------
step("scheduled reports, alerts and anomaly e-mails (kept in the outbox), PowerPoint export")
from services import alerts as alert_engine, reports
outbox = lambda: [dict(r) for r in db.engine.connect().execute(db.outbox.select().order_by(db.outbox.c.created_at)).mappings()]
n_before = len(outbox())
r = c.post(f"/api/projects/{LIVE}/schedules", json={"recipients": ["boss@example.com", "BOSS@example.com"],
                                                    "frequency": "weekly", "weekday": 0, "hour": 7}, headers=H(A, TEAM))
assert r.status_code == 200, r.text
SCH = r.json()["id"]
assert c.post(f"/api/projects/{LIVE}/schedules", json={"recipients": ["not-an-email"]}, headers=H(A, TEAM)).status_code == 400
sch = c.get(f"/api/projects/{LIVE}/schedules", headers=H(A, TEAM)).json()["schedules"][0]
assert sch["recipients"] == ["boss@example.com"]
nxt = datetime.fromisoformat(sch["next_run_at"])
assert nxt.weekday() == 0 and nxt.hour == 7
with db.engine.begin() as conn:
    conn.execute(db.report_schedules.update().values(next_run_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
assert scheduler.run_once()["reports"] == 1
mail = outbox()[-1]
assert mail["to_addr"] == "boss@example.com" and mail["status"] == "logged", "no SMTP: logged, not sent"
assert "Stripe revenue" in mail["subject"] and "Revenue" in mail["html"] and "Acme" in mail["html"], "branded"
assert "<script" not in mail["html"]
# alerts: threshold, change, anomaly
r = c.post(f"/api/projects/{LIVE}/alerts", json={"chart_id": "rev", "name": "Revenue above 1",
           "condition": "above", "threshold": 1, "recipients": ["boss@example.com"]}, headers=H(A, TEAM))
assert r.status_code == 200, r.text
assert c.post(f"/api/projects/{LIVE}/alerts", json={"chart_id": "nope", "name": "x", "condition": "above",
              "threshold": 1, "recipients": ["a@b.co"]}, headers=H(A, TEAM)).status_code == 400
assert c.post(f"/api/projects/{LIVE}/alerts", json={"chart_id": "rev", "name": "x", "condition": "below",
              "recipients": ["a@b.co"]}, headers=H(A, TEAM)).status_code == 400, "threshold required"
res = c.post(f"/api/projects/{LIVE}/alerts/check", headers=H(A, TEAM)).json()["results"]
assert res[0]["triggered"] and res[0]["sent"]
assert outbox()[-1]["subject"] == "Alert: Revenue above 1"
# refresh re-evaluates alerts but the cooldown prevents a second e-mail the same day
n_mail = len(outbox())
c.post(f"/api/projects/{LIVE}/refresh", headers=H(A, TEAM))
assert len(outbox()) == n_mail
spike = {"type": "line", "data": {"labels": [str(i) for i in range(12)], "partial_last": False,
                                  "series": [{"name": "s", "values": [100, 102, 98, 101, 99, 103, 100, 97, 101, 100, 102, 180]}]}}
assert alert_engine.check({"condition": "anomaly"}, spike)[0] is True
spike["data"]["series"][0]["values"][-1] = 104
assert alert_engine.check({"condition": "anomaly"}, spike)[0] is False
assert alert_engine.check({"condition": "change_pct", "threshold": 10}, {"type": "kpi", "data": {"value": 5, "delta_pct": -12}})[0]
assert reports.fmt(1234567, {"value_format": "currency", "currency": "EUR"}) == "1.2M"
# PowerPoint
heat = {"id": "h", "type": "heatmap", "title": "Heat", "x": "region", "series_by": "units",
        "metrics": [{"column": "revenue", "agg": "sum", "label": "R"}]}
table = {"id": "t", "type": "table", "title": "Top", "x": "region", "metrics": [{"column": "revenue", "agg": "sum", "label": "R"}]}
scatter = {"id": "s", "type": "scatter", "title": "Units vs revenue", "x": "units", "metrics": [{"column": "revenue", "agg": "none", "label": "R"}]}
donut = {"id": "d", "type": "donut", "title": "Mix", "x": "region", "metrics": [{"column": "revenue", "agg": "sum", "label": "R"}]}
line = {"id": "l", "type": "line", "title": "Trend", "x": "order_date", "time_grain": "month", "series_by": "region",
        "metrics": [{"column": "revenue", "agg": "sum", "label": "R"}]}
r = c.post("/api/export/pptx", json={"session_id": sid, "title": "Sales review", "insights": ["North leads."],
           "charts": [total_kpi, region_chart, heat, table, scatter, donut, line]}, headers=H(A, TEAM))
assert r.status_code == 200 and r.headers["content-type"].startswith("application/vnd.openxmlformats"), r.text[:300]
from pptx import Presentation
deck = Presentation(io.BytesIO(r.content))
kinds = [[sh.shape_type for sh in sl.shapes] for sl in deck.slides]
assert len(deck.slides) == 1 + 1 + 6 + 1, len(deck.slides)
n_charts = sum(1 for sl in deck.slides for sh in sl.shapes if sh.has_chart)
n_tables = sum(1 for sl in deck.slides for sh in sl.shapes if sh.has_table)
assert n_charts == 4 and n_tables == 2, (n_charts, n_tables)

# ---------------------------------------------------------------------------
step("Google sign-in: PKCE + state + nonce, signed ID token, one-time code; forged tokens refused")
import oauth
from urllib.parse import parse_qs, urlparse as _up
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
jwk = json.loads(RSAAlgorithm.to_jwk(key.public_key()))
jwk.update(kid="k1", use="sig", alg="RS256")
idp = {"claims": {}, "key": key, "token_calls": []}


def fake_idp(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/oauth2/v3/certs":
        return httpx.Response(200, json={"keys": [jwk]})
    if request.url.path == "/token":
        form = dict(httpx.QueryParams(request.content.decode()))
        idp["token_calls"].append(form)
        now = int(time.time())
        tok = pyjwt.encode({"iss": "https://accounts.google.com", "aud": "google-client", "iat": now, "exp": now + 300,
                            **idp["claims"]}, idp["key"], algorithm="RS256", headers={"kid": "k1"})
        return httpx.Response(200, json={"id_token": tok, "access_token": "x"})
    return httpx.Response(404)


oauth.TRANSPORT = httpx.MockTransport(fake_idp)
assert [p["id"] for p in c.get("/api/auth/oauth/providers").json()["providers"]] == ["google"]
assert c.get("/api/auth/oauth/microsoft/start", follow_redirects=False).status_code == 404, "not configured"


def google_login(claims, tamper=None):
    r = c.get("/api/auth/oauth/google/start", follow_redirects=False)
    assert r.status_code == 302
    q = parse_qs(_up(r.headers["location"]).query)
    assert q["code_challenge_method"] == ["S256"] and q["client_id"] == ["google-client"]
    idp["claims"] = {**claims, "nonce": q["nonce"][0]}
    if tamper:
        tamper(idp)
    cb = c.get("/api/auth/oauth/google/callback", params={"state": q["state"][0], "code": "abc"}, follow_redirects=False)
    back = parse_qs(_up(cb.headers["location"]).query)
    # the PKCE verifier sent to the token endpoint matches the challenge
    verifier = idp["token_calls"][-1]["code_verifier"]
    assert base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=") == q["code_challenge"][0]
    return back


import base64
back = google_login({"sub": "g-123", "email": "Carol@Example.com", "email_verified": True})
assert "login_code" in back, back
sess = c.post("/api/auth/oauth/exchange", json={"code": back["login_code"][0]}).json()
assert sess["user"]["email"] == "carol@example.com" and sess["access_token"]
assert c.post("/api/auth/oauth/exchange", json={"code": back["login_code"][0]}).status_code == 401, "single use"
assert c.post("/api/auth/login", json={"email": "carol@example.com", "password": "anything1!A"}).status_code == 401
assert c.get("/api/workspaces", headers=H(sess["access_token"])).json()["workspaces"][0]["personal"]
again = google_login({"sub": "g-123", "email": "carol@example.com", "email_verified": True})
assert c.post("/api/auth/oauth/exchange", json={"code": again["login_code"][0]}).json()["user"]["id"] == sess["user"]["id"]
# verified Google e-mail links to the existing password account
linked = google_login({"sub": "g-alice", "email": alice["user"]["email"], "email_verified": True})
assert c.post("/api/auth/oauth/exchange", json={"code": linked["login_code"][0]}).json()["user"]["id"] == alice["user"]["id"]
# unverified e-mail never takes over an account
assert "login_error" in google_login({"sub": "g-evil", "email": bob["user"]["email"], "email_verified": False})
# forged signature, wrong nonce, wrong audience
assert "login_error" in google_login({"sub": "g-x", "email": "x@example.com", "email_verified": True},
                                     tamper=lambda s: s.update(key=other_key))
idp["key"] = key
assert "login_error" in google_login({"sub": "g-x", "email": "x@example.com", "email_verified": True},
                                     tamper=lambda s: s["claims"].update(nonce="wrong"))
assert "login_error" in google_login({"sub": "g-x", "email": "x@example.com", "email_verified": True, "aud": "someone-else"})
# replayed / unknown state
assert "login_error" in parse_qs(_up(c.get("/api/auth/oauth/google/callback", params={"state": "nope", "code": "a"},
                                           follow_redirects=False).headers["location"]).query)

step("GDPR: export everything about me, delete my account (team workspaces survive)")
exp = c.get("/api/account/export", headers=H(B)).json()
assert exp["user"]["email"] == bob["user"]["email"] and any(w["id"] == TEAM for w in exp["workspaces"])
assert any(cm["body"] == "Thanks!" for cm in exp["comments"]) and exp["activity"]
assert c.post("/api/account/delete", json={"password": "wrong", "confirm": "DELETE"}, headers=H(B)).status_code == 403
assert c.post("/api/account/delete", json={"password": PW, "confirm": "nope"}, headers=H(B)).status_code == 400
assert c.post("/api/account/delete", json={"password": PW, "confirm": "DELETE"}, headers=H(B)).status_code == 200
assert c.get("/api/auth/me", headers=H(B)).status_code == 401
assert c.get(f"/api/projects/{PID}", headers=H(A, TEAM)).status_code == 200, "team project kept"
assert len(c.get("/api/workspaces/current/members", headers=H(A, TEAM)).json()["members"]) == 1
cm = c.get(f"/api/projects/{PID}/comments", headers=H(A, TEAM)).json()["comments"]
assert any(x["author"] == "Deleted user" for x in cm)
# deleting the owner of a workspace with a live subscription is refused
with db.engine.begin() as conn:
    conn.execute(db.workspaces.update().where(db.workspaces.c.id == personal_a).values(subscription_status="active"))
assert c.post("/api/account/delete", json={"password": PW, "confirm": "DELETE"}, headers=H(A)).status_code == 400

print("FEATURES OK")
FEATURE_BLOCKS = []
