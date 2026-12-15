"""Live data connectors.

Each connector turns a stored data source (kind + encrypted credentials + options)
into a DataFrame. They are used for the first import and for scheduled refreshes.

    sql        PostgreSQL / MySQL / SQL Server SELECT query (read-only, host checks)
    url        CSV, Excel or JSON file at an https address; Google Sheets share links
    stripe     charges, invoices, customers, subscriptions, payouts
    shopify    orders, products, customers
    hubspot    contacts, companies, deals
    ga4        Google Analytics 4 report (service-account key)
    bigquery   SELECT query on BigQuery (service-account key)
    snowflake  SELECT query through the Snowflake SQL API (key-pair auth)

Network calls go through `client()`; tests replace `TRANSPORT` with an
httpx.MockTransport so nothing leaves the machine.
"""
from __future__ import annotations

import base64
import hashlib
import io
import ipaddress
import json
import re
import socket
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urljoin, urlparse

import httpx
import jwt
import pandas as pd
from fastapi import HTTPException

from config import settings
from services.data_processor import DataProcessor, validate_select

TRANSPORT: Optional[httpx.BaseTransport] = None  # tests set an httpx.MockTransport
TIMEOUT = httpx.Timeout(30.0, connect=10.0)
_METADATA_NETS = [ipaddress.ip_network("169.254.0.0/16"), ipaddress.ip_network("fd00:ec2::/32")]


def client(**kw) -> httpx.Client:
    return httpx.Client(transport=TRANSPORT, timeout=TIMEOUT, follow_redirects=False,
                        headers={"User-Agent": "agent-bi/1.0"}, **kw)


def _row_limit() -> int:
    return settings.sql_row_limit


class ConnectorError(HTTPException):
    def __init__(self, message: str, status: int = 400):
        super().__init__(status_code=status, detail=message)


# ---------------------------------------------------------------------------
# Catalogue shown in the UI: fields to ask for, which of them are secret.
# ---------------------------------------------------------------------------
CATALOG: List[Dict[str, Any]] = [
    {"kind": "sql", "label": "SQL database", "group": "Databases",
     "help": "PostgreSQL, MySQL or SQL Server. The query runs read-only.",
     "secrets": [{"key": "connection_string", "label": "Connection string",
                  "placeholder": "postgresql://user:password@host:5432/db"}],
     "options": [{"key": "db_type", "label": "Database", "choices": ["postgresql", "mysql", "mssql"], "default": "postgresql"},
                 {"key": "query", "label": "SELECT query", "multiline": True}]},
    {"kind": "bigquery", "label": "BigQuery", "group": "Databases",
     "help": "Paste a service-account JSON key with the BigQuery Data Viewer and Job User roles.",
     "secrets": [{"key": "service_account_json", "label": "Service-account key (JSON)", "multiline": True}],
     "options": [{"key": "project_id", "label": "Project ID"},
                 {"key": "query", "label": "SELECT query (standard SQL)", "multiline": True}]},
    {"kind": "snowflake", "label": "Snowflake", "group": "Databases",
     "help": "Key-pair authentication: the user's RSA private key (PEM, unencrypted).",
     "secrets": [{"key": "private_key_pem", "label": "Private key (PEM)", "multiline": True}],
     "options": [{"key": "account", "label": "Account identifier", "placeholder": "myorg-account1"},
                 {"key": "user", "label": "User"},
                 {"key": "warehouse", "label": "Warehouse"},
                 {"key": "database", "label": "Database"},
                 {"key": "schema", "label": "Schema", "default": "PUBLIC"},
                 {"key": "role", "label": "Role (optional)"},
                 {"key": "query", "label": "SELECT query", "multiline": True}]},
    {"kind": "url", "label": "File link / Google Sheets", "group": "Files",
     "help": "An https link to a CSV, Excel or JSON file, or a Google Sheet shared as “Anyone with the link”.",
     "secrets": [{"key": "authorization", "label": "Authorization header (optional)", "optional": True}],
     "options": [{"key": "url", "label": "Link", "placeholder": "https://docs.google.com/spreadsheets/d/…"}]},
    {"kind": "stripe", "label": "Stripe", "group": "Sales & marketing",
     "help": "Use a restricted key with read access.",
     "secrets": [{"key": "api_key", "label": "Restricted API key", "placeholder": "rk_live_…"}],
     "options": [{"key": "resource", "label": "Data", "choices": ["charges", "invoices", "customers", "subscriptions", "payouts"], "default": "charges"}]},
    {"kind": "shopify", "label": "Shopify", "group": "Sales & marketing",
     "help": "Create a custom app in Shopify admin with read access and paste its Admin API token.",
     "secrets": [{"key": "access_token", "label": "Admin API access token"}],
     "options": [{"key": "shop", "label": "Shop domain", "placeholder": "my-store.myshopify.com"},
                 {"key": "resource", "label": "Data", "choices": ["orders", "products", "customers"], "default": "orders"}]},
    {"kind": "hubspot", "label": "HubSpot", "group": "Sales & marketing",
     "help": "Create a private app with CRM read scopes and paste its access token.",
     "secrets": [{"key": "access_token", "label": "Private app token"}],
     "options": [{"key": "object", "label": "Data", "choices": ["deals", "contacts", "companies"], "default": "deals"}]},
    {"kind": "ga4", "label": "Google Analytics 4", "group": "Sales & marketing",
     "help": "Add the service account's e-mail as a Viewer of the GA4 property, then paste its JSON key.",
     "secrets": [{"key": "service_account_json", "label": "Service-account key (JSON)", "multiline": True}],
     "options": [{"key": "property_id", "label": "Property ID", "placeholder": "123456789"},
                 {"key": "dimensions", "label": "Dimensions", "default": "date,sessionDefaultChannelGroup"},
                 {"key": "metrics", "label": "Metrics", "default": "sessions,totalUsers,conversions"},
                 {"key": "days", "label": "Days of history", "default": "90"}]},
]
KINDS = {c["kind"]: c for c in CATALOG}


def validate(kind: str, secrets: Dict[str, Any], options: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Keep only known fields and check the required ones are present."""
    spec = KINDS.get(kind)
    if spec is None:
        raise ConnectorError("Unknown data source type.")
    clean_secrets = {}
    for f in spec["secrets"]:
        v = str(secrets.get(f["key"]) or "").strip()
        if not v and not f.get("optional"):
            raise ConnectorError(f"{f['label']} is required.")
        if v:
            clean_secrets[f["key"]] = v
    clean_opts = {}
    for f in spec["options"]:
        v = str(options.get(f["key"]) if options.get(f["key"]) is not None else f.get("default", "")).strip()
        if f.get("choices") and v not in f["choices"]:
            raise ConnectorError(f"{f['label']}: choose one of {', '.join(f['choices'])}.")
        if not v and not f["label"].endswith("(optional)"):
            raise ConnectorError(f"{f['label']} is required.")
        clean_opts[f["key"]] = v
    return clean_secrets, clean_opts


def fetch(kind: str, secrets: Dict[str, Any], options: Dict[str, Any]) -> pd.DataFrame:
    fn: Callable[[Dict[str, Any], Dict[str, Any]], pd.DataFrame] = _FETCHERS[kind]
    try:
        df = fn(secrets, options)
    except HTTPException:
        raise
    except httpx.TimeoutException:
        raise ConnectorError("The data source did not answer in time.", 504)
    except httpx.HTTPError as e:
        raise ConnectorError(f"Could not reach the data source ({type(e).__name__}).", 502)
    if df is None or df.empty:
        raise ConnectorError("The data source returned no rows.")
    df = df.head(_row_limit()).copy()
    df.columns = DataProcessor._clean_column_names(df.columns)
    return _flatten(df)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _flatten(df: pd.DataFrame) -> pd.DataFrame:
    """Nested values (lists, dicts) become JSON text so every column is tabular."""
    for col in df.columns:
        if df[col].dtype == object and df[col].map(lambda v: isinstance(v, (dict, list))).any():
            df[col] = df[col].map(lambda v: json.dumps(v, default=str) if isinstance(v, (dict, list)) else v)
    return df


def _check_status(r: httpx.Response, service: str) -> None:
    if r.status_code in (401, 403):
        raise ConnectorError(f"{service} refused the credentials. Check the key and its permissions.", 400)
    if r.status_code == 404:
        raise ConnectorError(f"{service}: not found. Check the account, property or resource.", 400)
    if r.status_code == 429:
        raise ConnectorError(f"{service} is rate-limiting requests. Try again in a few minutes.", 429)
    if r.status_code >= 400:
        raise ConnectorError(f"{service} returned an error ({r.status_code}).", 502)


def check_public_host(host: Optional[str]) -> None:
    """Refuse addresses on private networks or cloud metadata (server-side request forgery)."""
    if not host:
        raise ConnectorError("The link has no host.")
    try:
        infos = socket.getaddrinfo(host, 443)
    except socket.gaierror:
        raise ConnectorError("Host not found: check the link.")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if any(ip in net for net in _METADATA_NETS):
            raise ConnectorError("This address is not allowed.", 403)
        if not settings.sql_allow_private_hosts and (ip.is_private or ip.is_loopback or ip.is_reserved or ip.is_link_local):
            raise ConnectorError("Links to private network addresses are not allowed.", 403)


def _service_account(raw: str) -> Dict[str, Any]:
    try:
        sa = json.loads(raw)
        assert sa.get("client_email") and sa.get("private_key")
        return sa
    except Exception:  # noqa: BLE001
        raise ConnectorError("The service-account key must be the JSON file downloaded from Google Cloud.")


def google_token(sa: Dict[str, Any], scope: str) -> str:
    now = int(time.time())
    assertion = jwt.encode({"iss": sa["client_email"], "scope": scope, "aud": "https://oauth2.googleapis.com/token",
                            "iat": now, "exp": now + 3600}, sa["private_key"], algorithm="RS256")
    with client() as c:
        r = c.post("https://oauth2.googleapis.com/token",
                   data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion})
    if r.status_code != 200:
        raise ConnectorError("Google refused the service-account key.")
    return r.json()["access_token"]


# ---------------------------------------------------------------------------
# Connectors
# ---------------------------------------------------------------------------
def _sql(secrets, options) -> pd.DataFrame:
    return DataProcessor.load_sql(options["query"], secrets["connection_string"], options.get("db_type") or "postgresql")


_SHEETS = re.compile(r"^/spreadsheets/d/([A-Za-z0-9_-]+)")
_DRIVE_FILE = re.compile(r"^/file/d/([A-Za-z0-9_-]+)")


class _Retry(Exception):
    """This download form does not apply to the file; try the next one."""


def sheet_export_url(url: str) -> str:
    """Turn a Google Sheets link into its CSV export link (keeps the selected tab)."""
    return download_candidates(url)[0]


def download_candidates(url: str) -> List[str]:
    """Links to try, in order, for one shared link.

    A native Google Sheet exports as CSV (keeping the selected tab). An Excel file uploaded to Drive
    and opened in Sheets (links with ``rtpof=true``) cannot export as CSV - Google answers 400 - but
    its .xlsx export works, so that is the fallback. Drive "file" links download the file itself.
    """
    u = urlparse(url)
    if u.netloc == "docs.google.com" and (m := _SHEETS.match(u.path or "")):
        sid = m.group(1)
        gid = (parse_qs(u.query).get("gid") or parse_qs(u.fragment).get("gid") or ["0"])[0]
        csv = f"https://docs.google.com/spreadsheets/d/{sid}/export?format=csv&gid={gid if gid.isdigit() else '0'}"
        xlsx = f"https://docs.google.com/spreadsheets/d/{sid}/export?format=xlsx"
        return [xlsx, csv] if parse_qs(u.query).get("rtpof") == ["true"] else [csv, xlsx]
    if u.netloc == "drive.google.com" and (m := _DRIVE_FILE.match(u.path or "")):
        return [f"https://drive.google.com/uc?export=download&id={m.group(1)}"]
    return [url]


def _download(url: str, headers: Dict[str, str], retry_on_400: bool) -> Tuple[bytes, str, str]:
    """GET a public https link, checking every redirect hop. Returns (bytes, content type, final url)."""
    limit = settings.max_upload_mb * 1024 * 1024
    with client() as c:
        for _ in range(5):  # follow redirects ourselves so each hop is checked
            u = urlparse(url)
            if u.scheme != "https":
                raise ConnectorError("Only https:// links are supported.")
            check_public_host(u.hostname)
            with c.stream("GET", url, headers=headers) as r:
                if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                    url = urljoin(url, r.headers["location"])
                    headers = {}  # never forward credentials to another host
                    continue
                if retry_on_400 and r.status_code in (400, 404):
                    raise _Retry()
                _check_status(r, "The link")
                buf = io.BytesIO()
                for chunk in r.iter_bytes():
                    buf.write(chunk)
                    if buf.tell() > limit:
                        raise ConnectorError(f"The file is larger than {settings.max_upload_mb} MB.", 413)
                return buf.getvalue(), r.headers.get("content-type", "").lower(), url
    raise ConnectorError("Too many redirects.")


def _url(secrets, options) -> pd.DataFrame:
    headers = {"Authorization": secrets["authorization"]} if secrets.get("authorization") else {}
    candidates = download_candidates(options["url"].strip())
    for i, candidate in enumerate(candidates):
        try:
            data, ctype, url = _download(candidate, headers, retry_on_400=i < len(candidates) - 1)
            break
        except _Retry:
            continue
    path = urlparse(url).path.lower()
    if "html" in ctype and b"<html" in data[:2000].lower():
        raise ConnectorError("The link returned a web page, not data. For Google Sheets, share it as “Anyone with the link”.")
    if "json" in ctype or path.endswith(".json"):
        payload = json.loads(data)
        if isinstance(payload, dict):
            payload = next((v for v in payload.values() if isinstance(v, list)), [payload])
        return pd.json_normalize(payload, max_level=1)
    # Excel by extension, content type, or the file's own signature (.xlsx is a zip; .xls is OLE2).
    excel_bytes = data[:4] == b"PK\x03\x04" or data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
    if path.endswith((".xlsx", ".xls")) or "spreadsheetml" in ctype or "ms-excel" in ctype or excel_bytes:
        return DataProcessor.load_from_bytes(data, "xlsx")
    return DataProcessor.load_from_bytes(data, "csv")


_STRIPE_MONEY = {"amount", "amount_captured", "amount_refunded", "amount_due", "amount_paid", "amount_remaining",
                 "subtotal", "total", "tax", "balance"}


def _stripe(secrets, options) -> pd.DataFrame:
    resource = options["resource"]
    rows: List[Dict[str, Any]] = []
    params: Dict[str, Any] = {"limit": 100}
    if resource == "subscriptions":
        params["status"] = "all"
    with client(auth=(secrets["api_key"], "")) as c:
        while len(rows) < _row_limit():
            r = c.get(f"https://api.stripe.com/v1/{resource}", params=params)
            _check_status(r, "Stripe")
            body = r.json()
            rows += body.get("data", [])
            if not body.get("has_more") or not body.get("data"):
                break
            params["starting_after"] = body["data"][-1]["id"]
    df = pd.json_normalize(rows, max_level=1)
    for col in df.columns:
        base = col.split(".")[-1]
        if base in ("created", "period_start", "period_end", "arrival_date", "current_period_start",
                    "current_period_end", "canceled_at", "due_date"):
            df[col] = pd.to_datetime(df[col], unit="s", errors="coerce")
        elif base in _STRIPE_MONEY and pd.api.types.is_numeric_dtype(df[col]):
            df[col] = df[col] / 100.0  # cents to currency units
    keep = [c for c in df.columns if not c.startswith(("metadata.", "payment_method_details.", "source.", "outcome."))
            and c not in ("object", "livemode")]
    return df[keep]


_SHOP = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$")
_LINK_NEXT = re.compile(r'<([^>]+)>;\s*rel="next"')


def _shopify(secrets, options) -> pd.DataFrame:
    shop = options["shop"].strip().lower().removeprefix("https://").rstrip("/")
    if not _SHOP.match(shop):
        raise ConnectorError("The shop domain must look like my-store.myshopify.com.")
    resource = options["resource"]
    url: Optional[str] = f"https://{shop}/admin/api/2024-10/{resource}.json"
    params: Optional[Dict[str, Any]] = {"limit": 250, **({"status": "any"} if resource == "orders" else {})}
    rows: List[Dict[str, Any]] = []
    with client(headers={"X-Shopify-Access-Token": secrets["access_token"]}) as c:
        while url and len(rows) < _row_limit():
            r = c.get(url, params=params)
            _check_status(r, "Shopify")
            rows += r.json().get(resource, [])
            m = _LINK_NEXT.search(r.headers.get("link", ""))
            nxt = m.group(1) if m else None
            url = nxt if nxt and urlparse(nxt).hostname == shop else None
            params = None
    df = pd.json_normalize(rows, max_level=1)
    for col in ("total_price", "subtotal_price", "total_tax", "total_discounts", "price"):
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
    drop = [c for c in df.columns if c.startswith(("line_items", "shipping_lines", "tax_lines", "discount_applications",
                                                   "note_attributes", "fulfillments", "refunds", "client_details"))]
    return df.drop(columns=drop)


_HUBSPOT_PROPS = {
    "deals": "dealname,amount,dealstage,pipeline,closedate,createdate,hs_lastmodifieddate,hubspot_owner_id",
    "contacts": "email,firstname,lastname,lifecyclestage,hs_lead_status,createdate,country,city,company",
    "companies": "name,domain,industry,numberofemployees,annualrevenue,country,city,createdate,lifecyclestage",
}


def _hubspot(secrets, options) -> pd.DataFrame:
    obj = options["object"]
    params: Dict[str, Any] = {"limit": 100, "properties": _HUBSPOT_PROPS[obj], "archived": "false"}
    rows: List[Dict[str, Any]] = []
    with client(headers={"Authorization": f"Bearer {secrets['access_token']}"}) as c:
        while len(rows) < _row_limit():
            r = c.get(f"https://api.hubapi.com/crm/v3/objects/{obj}", params=params)
            _check_status(r, "HubSpot")
            body = r.json()
            rows += [{"id": x.get("id"), **(x.get("properties") or {})} for x in body.get("results", [])]
            after = ((body.get("paging") or {}).get("next") or {}).get("after")
            if not after:
                break
            params["after"] = after
    df = pd.DataFrame(rows)
    for col in ("amount", "numberofemployees", "annualrevenue"):
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
    for col in ("closedate", "createdate", "hs_lastmodifieddate"):
        if col in df.columns:
            df[col] = pd.to_datetime(df[col], errors="coerce", utc=True).dt.tz_localize(None)
    return df


_GA_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_:]*$")


def _ga4(secrets, options) -> pd.DataFrame:
    prop = options["property_id"].strip().removeprefix("properties/")
    if not prop.isdigit():
        raise ConnectorError("The GA4 property ID is a number, e.g. 123456789.")
    dims = [d.strip() for d in options["dimensions"].split(",") if d.strip()][:9]
    mets = [m.strip() for m in options["metrics"].split(",") if m.strip()][:10]
    if not mets or not all(_GA_NAME.match(x) for x in dims + mets):
        raise ConnectorError("Use GA4 API names for dimensions and metrics, separated by commas.")
    days = max(1, min(int(options.get("days") or 90), 1095))
    token = google_token(_service_account(secrets["service_account_json"]),
                         "https://www.googleapis.com/auth/analytics.readonly")
    body = {"dateRanges": [{"startDate": f"{days}daysAgo", "endDate": "today"}],
            "dimensions": [{"name": d} for d in dims], "metrics": [{"name": m} for m in mets],
            "limit": _row_limit()}
    with client(headers={"Authorization": f"Bearer {token}"}) as c:
        r = c.post(f"https://analyticsdata.googleapis.com/v1beta/properties/{prop}:runReport", json=body)
    _check_status(r, "Google Analytics")
    data = r.json()
    dh = [h["name"] for h in data.get("dimensionHeaders", [])]
    mh = [h["name"] for h in data.get("metricHeaders", [])]
    rows = [{**{dh[i]: v["value"] for i, v in enumerate(row.get("dimensionValues", []))},
             **{mh[i]: v["value"] for i, v in enumerate(row.get("metricValues", []))}} for row in data.get("rows", [])]
    df = pd.DataFrame(rows, columns=dh + mh)
    for m in mh:
        df[m] = pd.to_numeric(df[m], errors="coerce")
    if "date" in df.columns:
        df["date"] = pd.to_datetime(df["date"], format="%Y%m%d", errors="coerce")
    return df


def _bigquery(secrets, options) -> pd.DataFrame:
    project = options["project_id"].strip()
    if not re.match(r"^[a-z][a-z0-9-]{4,61}[a-z0-9]$", project):
        raise ConnectorError("Invalid BigQuery project ID.")
    query = validate_select(options["query"])
    token = google_token(_service_account(secrets["service_account_json"]),
                         "https://www.googleapis.com/auth/bigquery.readonly")
    body = {"query": query, "useLegacySql": False, "maxResults": _row_limit(), "timeoutMs": 60000}
    with client(headers={"Authorization": f"Bearer {token}"}) as c:
        r = c.post(f"https://bigquery.googleapis.com/bigquery/v2/projects/{project}/queries", json=body)
    if r.status_code == 400:
        msg = (r.json().get("error") or {}).get("message", "query failed")
        raise ConnectorError(f"BigQuery: {msg[:200]}")
    _check_status(r, "BigQuery")
    data = r.json()
    if not data.get("jobComplete", True):
        raise ConnectorError("BigQuery is still running the query. Try a smaller query.", 504)
    fields = data.get("schema", {}).get("fields", [])
    names = [f["name"] for f in fields]
    rows = [[cell.get("v") for cell in row.get("f", [])] for row in data.get("rows", [])]
    df = pd.DataFrame(rows, columns=names)
    for f in fields:
        t = f.get("type")
        if t in ("INTEGER", "INT64", "FLOAT", "FLOAT64", "NUMERIC", "BIGNUMERIC"):
            df[f["name"]] = pd.to_numeric(df[f["name"]], errors="coerce")
        elif t == "TIMESTAMP":
            df[f["name"]] = pd.to_datetime(pd.to_numeric(df[f["name"]], errors="coerce"), unit="s")
        elif t in ("DATE", "DATETIME"):
            df[f["name"]] = pd.to_datetime(df[f["name"]], errors="coerce")
    return df


_SF_ACCOUNT = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{1,100}$")
_SF_IDENT = re.compile(r"^[A-Za-z0-9_$\"]{1,255}$")


def snowflake_jwt(account: str, user: str, private_key_pem: str) -> str:
    from cryptography.hazmat.primitives import serialization

    try:
        key = serialization.load_pem_private_key(private_key_pem.encode(), password=None)
    except Exception:  # noqa: BLE001
        raise ConnectorError("The Snowflake private key must be an unencrypted PEM key.")
    pub = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    fingerprint = "SHA256:" + base64.b64encode(hashlib.sha256(pub).digest()).decode()
    acct = account.split(".")[0].upper()
    qualified = f"{acct}.{user.upper()}"
    now = int(time.time())
    return jwt.encode({"iss": f"{qualified}.{fingerprint}", "sub": qualified, "iat": now, "exp": now + 3600},
                      key, algorithm="RS256")


def _snowflake(secrets, options) -> pd.DataFrame:
    account = options["account"].strip().lower().removesuffix(".snowflakecomputing.com")
    if not _SF_ACCOUNT.match(account):
        raise ConnectorError("Invalid Snowflake account identifier.")
    for k in ("user", "warehouse", "database", "schema"):
        if not _SF_IDENT.match(options[k]):
            raise ConnectorError(f"Invalid Snowflake {k}.")
    query = validate_select(options["query"])
    token = snowflake_jwt(account, options["user"], secrets["private_key_pem"])
    body = {"statement": f"SELECT * FROM ({query}) LIMIT {_row_limit()}", "timeout": 60,
            "warehouse": options["warehouse"], "database": options["database"], "schema": options["schema"]}
    if options.get("role"):
        body["role"] = options["role"]
    headers = {"Authorization": f"Bearer {token}", "X-Snowflake-Authorization-Token-Type": "KEYPAIR_JWT",
               "Accept": "application/json"}
    with client(headers=headers) as c:
        r = c.post(f"https://{account}.snowflakecomputing.com/api/v2/statements", json=body)
    if r.status_code == 422:
        raise ConnectorError(f"Snowflake: {r.json().get('message', 'query failed')[:200]}")
    if r.status_code == 202:
        raise ConnectorError("Snowflake is still running the query. Try a smaller query.", 504)
    _check_status(r, "Snowflake")
    data = r.json()
    cols = data.get("resultSetMetaData", {}).get("rowType", [])
    df = pd.DataFrame(data.get("data", []), columns=[c["name"] for c in cols])
    for c in cols:
        t = (c.get("type") or "").lower()
        if t in ("fixed", "real", "number", "float"):
            df[c["name"]] = pd.to_numeric(df[c["name"]], errors="coerce")
        elif t.startswith("date"):
            df[c["name"]] = pd.to_datetime(pd.to_numeric(df[c["name"]], errors="coerce"), unit="D", errors="coerce")
        elif t.startswith("timestamp"):
            df[c["name"]] = pd.to_datetime(pd.to_numeric(df[c["name"]].astype(str).str.split(" ").str[0], errors="coerce"),
                                           unit="s", errors="coerce")
    return df


_FETCHERS = {"sql": _sql, "url": _url, "stripe": _stripe, "shopify": _shopify, "hubspot": _hubspot,
             "ga4": _ga4, "bigquery": _bigquery, "snowflake": _snowflake}
