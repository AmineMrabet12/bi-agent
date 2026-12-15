"""End-to-end API smoke test with Claude mocked out (no API key needed, no cost).

Run: ./run.sh test   (or: python backend/tests/smoke_test.py)
"""
import io, json, os, sys, zipfile, tempfile
from pathlib import Path
os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["ANTHROPIC_API_KEY"] = "test"
os.environ["AUTH_REQUIRED"] = "false"
# Throwaway SQLite by default; set SMOKE_DATABASE_URL to run the same checks against Postgres.
os.environ["DATABASE_URL"] = os.environ.get("SMOKE_DATABASE_URL", "")
os.environ.pop("AUTH_SECRET", None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
OUT = Path(tempfile.mkdtemp())
import numpy as np, pandas as pd
from fastapi.testclient import TestClient
import services.llm as llm, services.bi_agent as ba

rng = np.random.default_rng(1)
n = 600
df = pd.DataFrame({
    "order_date": pd.date_range("2023-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
    "region": rng.choice(["North","South","East","West"], n),
    "category": rng.choice(["A","B","C","D","E"], n),
    "revenue": rng.gamma(2, 500, n).round(2),
    "units": rng.integers(1, 20, n),
    "customer": [f"c{i%120}" for i in range(n)],
})
df.loc[::17, "revenue"] = np.nan
df = pd.concat([df, df.head(5)])
csv = df.to_csv(index=False).encode()

def spec(**kw):
    base = dict(id="c", title="T", description="", insight="", type="bar", source="data", x="", series_by="",
                metrics=[{"column":"","agg":"count","label":"Count"}], time_grain="none", filters=[], sort="none",
                limit=0, bins=0, value_format="number", currency="", palette="brand", highlight="none", span=1)
    base.update(kw); return base

DASH = [
  spec(id="k1", type="kpi", title="Revenue", x="order_date", metrics=[{"column":"revenue","agg":"sum","label":"Revenue"}], value_format="currency", currency="EUR"),
  spec(id="k2", type="kpi", title="Orders", metrics=[{"column":"","agg":"count","label":"Orders"}]),
  spec(id="l1", type="line", title="Revenue trend", x="order_date", time_grain="month", metrics=[{"column":"revenue","agg":"sum","label":"Revenue"}], span=2),
  spec(id="a1", type="area", title="By region", x="order_date", series_by="region", time_grain="quarter", metrics=[{"column":"revenue","agg":"sum","label":"Revenue"}]),
  spec(id="b1", type="horizontal_bar", title="Top customers", x="customer", metrics=[{"column":"revenue","agg":"sum","label":"Revenue"}], limit=8),
  spec(id="s1", type="stacked_bar", title="Cat x region", x="category", series_by="region", metrics=[{"column":"units","agg":"sum","label":"Units"}]),
  spec(id="d1", type="donut", title="Share", x="category", metrics=[{"column":"revenue","agg":"sum","label":"Revenue"}], filters=[{"column":"region","op":"in","value":"North,South"}]),
  spec(id="h1", type="histogram", title="Rev dist", x="revenue", bins=15),
  spec(id="sc", type="scatter", title="Units vs rev", x="units", series_by="region", metrics=[{"column":"revenue","agg":"none","label":"Revenue"}]),
  spec(id="hm", type="heatmap", title="Heat", x="category", series_by="region", metrics=[{"column":"revenue","agg":"mean","label":"Avg"}]),
  spec(id="tb", type="table", title="Table", x="region", metrics=[{"column":"revenue","agg":"sum","label":"Rev"},{"column":"units","agg":"mean","label":"Avg units"}]),
  spec(id="fn", type="funnel", title="Funnel", x="category", metrics=[{"column":"units","agg":"sum","label":"Units"}], filters=[{"column":"revenue","op":"gt","value":"100"}]),
  spec(id="bad", type="bar", title="Broken", x="nope"),
]
QUAL = [spec(id="q1", type="horizontal_bar", source="quality_scores", x="dimension", metrics=[{"column":"score","agg":"max","label":"Score"}]),
        spec(id="q2", type="horizontal_bar", source="missing_by_column", x="column", metrics=[{"column":"missing_pct","agg":"max","label":"%"}], filters=[{"column":"missing","op":"gt","value":"0"}]),
        spec(id="q3", type="donut", source="duplicates", x="status", metrics=[{"column":"rows","agg":"sum","label":"Rows"}]),
        spec(id="q4", type="kpi", source="quality_scores", filters=[{"column":"dimension","op":"eq","value":"Completeness"}], metrics=[{"column":"score","agg":"max","label":"Completeness"}])]
calls = []
def fake(*, system, prompt, schema, owner, effort="medium", max_tokens=16000):
    calls.append(prompt[:60])
    props = schema.get("properties", {})
    if "charts" in props:
        return {"charts": QUAL if "data-quality" in prompt else DASH}
    if "insights" in props: return {"insights": ["Revenue grew.", "North leads."]}
    if "executive_summary" in props: return {"executive_summary":"x","key_findings":["a"],"recommendations":["b"],"sections":[{"chart_index":0,"analysis":"a","insight":"i"}]}
    if "operations" in props: return {"operations":[{"operation_type":"fill_missing","description":"fill","columns_affected":["revenue"],"parameters":{"method":"median","value":"","target_type":"none"}},{"operation_type":"remove_duplicates","description":"dups","columns_affected":[],"parameters":{"method":"none","value":"","target_type":"none"}}],"reasoning":"r","expected_impact":"e"}
    if "overall_description" in props: return {"overall_description":"Sales","columns":[{"column":"revenue","description":"Revenue"}]}
    if "suggestions" in props: return {"suggestions":[{"name":"P","description":"d","rows":["region"],"columns":["category"],"values":["revenue"],"aggfunc":"sum"}]}
    if "type" in props and "metrics" in props:  # single chart
        return spec(id="new", type="bar", title="Fixed", x="region", metrics=[{"column":"revenue","agg":"sum","label":"Rev"}])
    raise AssertionError(schema)
ba.generate_json = fake

from main import app
A = {"X-Client-Id": "a"*32}; B = {"X-Client-Id": "b"*32}
c = TestClient(app, raise_server_exceptions=False)

r = c.post("/api/upload", files={"file": ("sales.csv", csv, "text/csv")}, headers=A); assert r.status_code == 200, r.text
sid = r.json()["session_id"]; print("upload ok", r.json()["shape"])
assert c.post("/api/upload", files={"file": ("x.csv", csv)}).status_code == 401
assert c.post("/api/data-meta", json={"session_id": sid}, headers=B).status_code == 404, "tenant isolation"
assert c.post("/api/data-meta", json={"session_id": "../../etc"}, headers=A).status_code == 404
assert c.get("/api/debug/sessions").status_code == 404
r = c.post("/api/generate-dictionary", json={"session_id": sid}, headers=A); assert r.status_code == 200, r.text
r = c.post("/api/data-quality", json={"session_id": sid}, headers=A); assert r.status_code == 200, r.text
print("quality charts", [ (ch["id"], list(ch["data"].keys())) for ch in r.json()["charts"]], r.json()["warnings"])
r = c.post("/api/analyze", json={"session_id": sid}, headers=A); assert r.status_code == 200, r.text
ops = r.json()["proposal"]["operations"]
r = c.post("/api/apply-cleaning", json={"session_id": sid, "operations": ops}, headers=A); assert r.status_code == 200, r.text
print("cleaned shape", r.json()["shape"], "missing rev", r.json()["summary"]["missing_values"]["revenue"])
r = c.post("/api/generate-dashboard", json={"session_id": sid, "language": "fr"}, headers=A); assert r.status_code == 200, r.text
d = r.json(); print("dash", len(d["charts"]), "warnings", d["warnings"])
r = c.post("/api/chart-action", json={"session_id": sid, "chart": d["charts"][2], "action": "custom", "user_request": "by region"}, headers=A); assert r.status_code == 200, r.text
assert r.json()["chart"]["id"] == "l1"
r = c.post("/api/generate-report", json={"charts": d["charts"]}, headers=A); assert r.status_code == 200, r.text
r = c.post("/api/suggest-tcd", json={"session_id": sid}, headers=A); sug = r.json()["suggestions"]
r = c.post("/api/generate-tcd", json={"session_id": sid, "configs": sug}, headers=A); assert r.status_code == 200 and "error" not in r.json()["tcds"][0], r.text
def check_pbir(z):
    """The Power BI project must use the PBIR report format and only reference fields that exist."""
    names = z.namelist()
    root = next(n.split("/")[0] for n in names if n.endswith(".Report/definition.pbir"))
    pbir = json.loads(z.read(f"{root}/definition.pbir"))
    assert pbir["version"] == "4.0" and pbir["datasetReference"]["byPath"]["path"].endswith(".SemanticModel"), pbir
    assert f"{root}/report.json" not in names, "legacy report.json must not be written"
    req = {"definition/version.json": ["$schema", "version"], "definition/report.json": ["$schema", "themeCollection"],
           "definition/pages/pages.json": ["$schema"]}
    for path, keys in req.items():
        doc = json.loads(z.read(f"{root}/{path}"))
        assert all(k in doc for k in keys), (path, doc)
    pages = json.loads(z.read(f"{root}/definition/pages/pages.json"))
    page_dir = f"{root}/definition/pages/{pages['activePageName']}"
    page = json.loads(z.read(f"{page_dir}/page.json"))
    assert page["name"] == pages["activePageName"] and len(page["name"]) <= 50
    assert page["displayOption"] in ("FitToPage", "FitToWidth", "ActualSize") and page["width"] > 0 and page["height"] > 0
    model = json.loads(z.read(next(n for n in names if n.endswith("model.bim"))))["model"]["tables"][0]
    cols = {c["name"] for c in model["columns"]}
    meas = {m["name"] for m in model["measures"]}
    visuals = [n for n in names if n.startswith(page_dir + "/visuals/") and n.endswith("/visual.json")]
    assert visuals
    for vpath in visuals:
        v = json.loads(z.read(vpath))
        assert vpath.split("/")[-2] == v["name"] and {"$schema", "name", "position", "visual"} <= set(v)
        assert {"x", "y", "width", "height"} <= set(v["position"])
        qs = v["visual"]["query"]["queryState"]
        if v["visual"]["visualType"] == "scatterChart":
            assert set(qs) == {"Category", "X", "Y"}, qs.keys()
        for role, bucket in qs.items():
            for p in bucket["projections"]:
                (kind, expr), = p["field"].items()
                assert expr["Expression"]["SourceRef"]["Entity"] == model["name"]
                assert expr["Property"] in (meas if kind == "Measure" else cols), (role, kind, expr["Property"])
                assert p["queryRef"] == f"{model['name']}.{expr['Property']}"
    print("pbir ok", len(visuals), "visuals")

for kind in ("powerbi", "quicksight"):
    r = c.post(f"/api/export/{kind}", json={"session_id": sid, "title": "Sales Overview", "charts": d["charts"]}, headers=A)
    assert r.status_code == 200, r.text
    z = zipfile.ZipFile(io.BytesIO(r.content)); print(kind, z.namelist())
    z.extractall(OUT / kind)
    if kind == "powerbi":
        check_pbir(z)
r = c.post("/api/embeds", json={"session_id": sid, "title": "Sales", "charts": d["charts"], "insights": d["insights"], "allowed_origins": ["https://client.example.com/path"]}, headers=A)
assert r.status_code == 200, r.text; e = r.json(); print("embed", e["embed_id"], e["allowed_origins"])
assert c.get(f"/api/embeds/{e['embed_id']}/public").status_code == 200
assert c.post("/api/embeds", json={"embed_id": e["embed_id"], "title": "hijack", "charts": []}, headers=B).status_code == 404
assert c.post("/api/embeds", json={"title":"x","charts":[],"allowed_origins":["javascript:alert(1)"]}, headers=A).status_code == 400
assert len(c.get("/api/embeds", headers=A).json()["embeds"]) == 1
assert c.delete(f"/api/embeds/{e['embed_id']}", headers=B).status_code == 404
assert c.delete(f"/api/embeds/{e['embed_id']}", headers=A).status_code == 200
assert c.get(f"/api/embeds/{e['embed_id']}/public").status_code == 404
print("usage", c.get("/api/usage", headers=A).json()["today"])
# Accounts and projects
import uuid as _uuid
mail = f"smoke-{_uuid.uuid4().hex[:8]}@example.com"; pw = "Str0ng!pass"
assert c.post("/api/auth/signup", json={"email": mail, "password": "weak"}).status_code == 400
r = c.post("/api/auth/signup", json={"email": mail.upper(), "password": pw, "language": "fr"}); assert r.status_code == 200, r.text
assert r.json()["user"]["email"] == mail
assert c.post("/api/auth/signup", json={"email": mail, "password": pw}).status_code == 409
assert c.post("/api/auth/login", json={"email": mail, "password": "Wrong!pass1"}).status_code == 401
assert c.post("/api/auth/login", json={"email": "nobody@example.com", "password": pw}).status_code == 401
tok = c.post("/api/auth/login", json={"email": mail, "password": pw}).json()["access_token"]
U = {**A, "Authorization": f"Bearer {tok}"}
assert c.get("/api/auth/me", headers=U).json()["user"]["language"] == "fr"
assert c.get("/api/auth/me", headers={**A, "Authorization": "Bearer nope"}).status_code == 401
assert c.get("/api/projects", headers=A).status_code == 401, "projects need sign-in"
state = {"steps": [{"id": "upload", "status": "completed"}], "dashboards": {"t": {"charts": d["charts"]}}}
r = c.post("/api/projects", json={"name": "Sales", "state": state}, headers=U); assert r.status_code == 200, r.text
pid = r.json()["id"]
lst = c.get("/api/projects", headers=U).json()["projects"]
assert len(lst) == 1 and lst[0]["steps"][0]["status"] == "completed" and "state" not in lst[0]
assert c.put(f"/api/projects/{pid}", json={"name": "Sales Q3"}, headers=U).status_code == 200
got = c.get(f"/api/projects/{pid}", headers=U).json()
assert got["name"] == "Sales Q3" and len(got["state"]["dashboards"]["t"]["charts"]) == len(d["charts"])
tok2 = c.post("/api/auth/signup", json={"email": "x" + mail, "password": pw}).json()["access_token"]
V = {**B, "Authorization": f"Bearer {tok2}"}
assert c.get(f"/api/projects/{pid}", headers=V).status_code == 404, "project isolation"
assert c.delete(f"/api/projects/{pid}", headers=V).status_code == 404
assert c.get("/api/projects/not-a-uuid", headers=U).status_code == 404
assert c.put("/api/cleaning-configs", json={"file_name": "sales.csv", "cleaning_steps": ops}, headers=U).status_code == 200
assert c.put("/api/cleaning-configs", json={"file_name": "sales.csv", "cleaning_steps": ops[:1]}, headers=U).status_code == 200
assert len(c.get("/api/cleaning-configs", params={"file_name": "sales.csv"}, headers=U).json()["cleaning_steps"]) == 1
assert c.get("/api/cleaning-configs", params={"file_name": "sales.csv"}, headers=V).json()["cleaning_steps"] is None
assert c.delete(f"/api/projects/{pid}", headers=U).status_code == 200
assert c.get("/api/projects", headers=U).json()["projects"] == []
print("accounts + projects ok")
# SQL guards
from services.data_processor import validate_select, safe_url
from fastapi import HTTPException
for bad in ["DROP TABLE x", "select 1; drop table x", "SELECT pg_sleep(10)", "WITH a AS (DELETE FROM t RETURNING *) SELECT * FROM a"]:
    try: validate_select(bad); raise AssertionError(f"SQL not blocked: {bad}")
    except HTTPException: pass
for bad in ["sqlite:////etc/passwd", "postgresql://u:p@169.254.169.254/db"]:
    try: safe_url(bad); raise AssertionError(f"URL not blocked: {bad}")
    except HTTPException as ex: pass
print("security headers", {k:v for k,v in c.get("/api/health").headers.items() if k.startswith(("x-","content-security"))})
print("ALL OK")
