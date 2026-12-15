"""Industry templates: dashboard guidance for the AI plus a realistic sample dataset.

Sample data is generated (seeded, so it is the same every time) and labelled as
sample data in its name; it lets a new user see a finished dashboard in a minute.
"""
from __future__ import annotations

from typing import Any, Callable, Dict, List

import numpy as np
import pandas as pd


def _dates(rng, n: int, days: int = 540) -> pd.Series:
    end = pd.Timestamp("2026-11-30")
    offsets = np.sort(rng.integers(0, days, n))
    return pd.Series((end - pd.to_timedelta(days - offsets, unit="D")).normalize())


def _ecommerce(rng) -> pd.DataFrame:
    n = 6000
    cats = ["Apparel", "Shoes", "Accessories", "Home", "Beauty"]
    price = {"Apparel": 45, "Shoes": 85, "Accessories": 25, "Home": 60, "Beauty": 30}
    cat = rng.choice(cats, n, p=[0.32, 0.18, 0.2, 0.15, 0.15])
    qty = rng.integers(1, 4, n)
    unit = np.array([price[c] for c in cat]) * rng.uniform(0.7, 1.4, n)
    disc = rng.choice([0, 0, 0, 0.1, 0.2], n)
    return pd.DataFrame({
        "order_date": _dates(rng, n), "order_id": [f"SO-{100000 + i}" for i in range(n)],
        "channel": rng.choice(["Organic", "Paid search", "Social", "Email", "Referral"], n, p=[0.3, 0.25, 0.2, 0.15, 0.1]),
        "country": rng.choice(["France", "Germany", "Spain", "Italy", "Belgium", "Netherlands"], n),
        "category": cat, "quantity": qty, "unit_price": unit.round(2), "discount_pct": disc,
        "revenue": (qty * unit * (1 - disc)).round(2),
        "returned": rng.random(n) < np.where(cat == "Shoes", 0.12, 0.05),
        "new_customer": rng.random(n) < 0.35,
    })


def _saas(rng) -> pd.DataFrame:
    n = 1800
    plan = rng.choice(["Starter", "Growth", "Business"], n, p=[0.55, 0.33, 0.12])
    mrr = np.select([plan == "Starter", plan == "Growth"], [29, 99], 299) * rng.choice([1, 1, 1, 2, 3], n)
    start = _dates(rng, n, 900)
    churned = rng.random(n) < np.select([plan == "Starter", plan == "Growth"], [0.32, 0.18], 0.08)
    lifetimes = rng.integers(30, 600, n)
    ends = (start + pd.to_timedelta(lifetimes, unit="D")).clip(upper=pd.Timestamp("2026-11-30"))
    churn_date = ends.where(churned)
    return pd.DataFrame({
        "signup_date": start, "account_id": [f"ACC-{5000 + i}" for i in range(n)], "plan": plan, "mrr": mrr,
        "seats": rng.integers(1, 40, n), "acquisition_channel": rng.choice(["Inbound", "Outbound", "Partner", "Product-led"], n),
        "region": rng.choice(["EMEA", "North America", "APAC", "LATAM"], n, p=[0.45, 0.35, 0.12, 0.08]),
        "status": np.where(churned, "Churned", "Active"), "churn_date": churn_date,
        "nps": rng.integers(-20, 80, n), "support_tickets": rng.poisson(3, n),
    })


def _marketing(rng) -> pd.DataFrame:
    days = pd.date_range("2026-01-01", "2026-11-30", freq="D")
    rows = []
    for ch, cpc, cvr in [("Google Ads", 1.2, 0.045), ("Meta", 0.7, 0.025), ("LinkedIn", 4.5, 0.06), ("TikTok", 0.4, 0.015)]:
        for camp in ("Brand", "Prospecting", "Retargeting"):
            spend = rng.gamma(4, 60, len(days)) * (1.6 if camp == "Prospecting" else 1)
            clicks = (spend / (cpc * rng.uniform(0.8, 1.2, len(days)))).astype(int)
            conv = rng.binomial(clicks, cvr * (2 if camp == "Retargeting" else 1))
            rows.append(pd.DataFrame({"date": days, "channel": ch, "campaign": camp, "spend": spend.round(2),
                                      "impressions": (clicks * rng.uniform(40, 90, len(days))).astype(int),
                                      "clicks": clicks, "conversions": conv,
                                      "revenue": (conv * rng.uniform(60, 140, len(days))).round(2)}))
    return pd.concat(rows, ignore_index=True)


def _retail(rng) -> pd.DataFrame:
    days = pd.date_range("2025-06-01", "2026-11-30", freq="D")
    stores = {"Paris Centre": 1.5, "Lyon": 1.0, "Marseille": 0.9, "Lille": 0.8, "Bordeaux": 0.85, "Nantes": 0.7}
    rows = []
    for store, size in stores.items():
        season = 1 + 0.25 * np.sin((days.dayofyear - 80) / 365 * 2 * np.pi) + np.where(days.month == 12, 0.4, 0)
        weekend = np.where(days.dayofweek >= 5, 1.35, 1.0)
        visitors = (rng.normal(900, 90, len(days)) * size * season * weekend).astype(int)
        tx = rng.binomial(visitors, 0.23)
        rows.append(pd.DataFrame({"date": days, "store": store, "visitors": visitors, "transactions": tx,
                                  "sales": (tx * rng.normal(38, 5, len(days))).round(2),
                                  "staff_hours": (rng.normal(70, 6, len(days)) * size).round(1)}))
    return pd.concat(rows, ignore_index=True)


def _restaurant(rng) -> pd.DataFrame:
    n = 9000
    items = {"Burger": (14, "Mains"), "Salad": (11, "Mains"), "Pasta": (13, "Mains"), "Fries": (4.5, "Sides"),
             "Soda": (3, "Drinks"), "Wine glass": (6.5, "Drinks"), "Dessert": (6, "Desserts"), "Coffee": (2.5, "Drinks")}
    names = rng.choice(list(items), n, p=[0.2, 0.12, 0.13, 0.15, 0.13, 0.09, 0.1, 0.08])
    when = _dates(rng, n, 300) + pd.to_timedelta(rng.choice([12, 13, 14, 19, 20, 21], n), unit="h")
    return pd.DataFrame({"order_time": when, "item": names, "category": [items[x][1] for x in names],
                         "price": [items[x][0] for x in names], "quantity": rng.integers(1, 3, n),
                         "service": np.where(when.dt.hour < 16, "Lunch", "Dinner"),
                         "order_type": rng.choice(["Dine-in", "Takeaway", "Delivery"], n, p=[0.6, 0.2, 0.2]),
                         "food_cost": [round(items[x][0] * 0.3, 2) for x in names]})


def _finance(rng) -> pd.DataFrame:
    months = pd.date_range("2025-01-01", "2026-11-01", freq="MS")
    lines = [("Revenue", "Product sales", 420_000), ("Revenue", "Services", 95_000),
             ("Cost of sales", "Materials", -150_000), ("Cost of sales", "Logistics", -38_000),
             ("Operating expenses", "Salaries", -160_000), ("Operating expenses", "Marketing", -42_000),
             ("Operating expenses", "Rent", -24_000), ("Operating expenses", "Software", -9_000)]
    rows = []
    for i, m in enumerate(months):
        for cat, acct, base in lines:
            growth = 1 + 0.012 * i
            actual = base * growth * rng.normal(1, 0.06)
            rows.append({"month": m, "category": cat, "account": acct, "department": rng.choice(["Sales", "Ops", "G&A"]),
                         "actual": round(actual, 2), "budget": round(base * (1 + 0.01 * i), 2)})
    return pd.DataFrame(rows)


TEMPLATES: List[Dict[str, Any]] = [
    {"id": "ecommerce", "name": "E-commerce sales", "industry": "Retail & e-commerce", "icon": "shopping-cart",
     "description": "Revenue, orders, average basket, channels, returns and new vs returning customers.",
     "guidance": "Online store. Headline KPIs: revenue, orders (count_distinct order_id), average order value, "
                 "return rate. Show revenue trend by month, revenue by channel and category, top countries, "
                 "new vs returning customers, and discount impact.",
     "make": _ecommerce},
    {"id": "saas", "name": "SaaS subscriptions", "industry": "Software", "icon": "repeat",
     "description": "MRR, active accounts, churn by plan, signups by channel, NPS.",
     "guidance": "Subscription business. Headline KPIs: active MRR (sum mrr filtered status eq Active), active "
                 "accounts, churned accounts, average NPS. Show signups by month, MRR by plan, churn by plan and "
                 "channel, region split and support load.",
     "make": _saas},
    {"id": "marketing", "name": "Marketing campaigns", "industry": "Marketing & agencies", "icon": "megaphone",
     "description": "Spend, clicks, conversions, revenue and efficiency by channel and campaign.",
     "guidance": "Paid marketing performance. Headline KPIs: spend, conversions, revenue, clicks. Show spend vs "
                 "revenue by month, conversions by channel, revenue by campaign, and a heatmap of conversions by "
                 "channel and campaign.",
     "make": _marketing},
    {"id": "retail", "name": "Store performance", "industry": "Physical retail", "icon": "store",
     "description": "Footfall, transactions, sales and staffing across stores.",
     "guidance": "Chain of physical stores. Headline KPIs: sales, transactions, visitors, staff hours. Show sales "
                 "by month, sales by store, visitors by store, seasonality by week and store comparison table.",
     "make": _retail},
    {"id": "restaurant", "name": "Restaurant", "industry": "Hospitality", "icon": "utensils",
     "description": "Sales by item and service, order types, food cost.",
     "guidance": "Restaurant point-of-sale lines. Revenue is price x quantity per line (use the price column summed "
                 "when no revenue column exists). Show best-selling items, lunch vs dinner, order types, category "
                 "mix and daily trend.",
     "make": _restaurant},
    {"id": "finance", "name": "Finance P&L", "industry": "Finance", "icon": "landmark",
     "description": "Actuals vs budget by month, category and account.",
     "guidance": "Monthly profit and loss. Revenue lines are positive, costs negative. Headline KPIs: total "
                 "revenue (filter category eq Revenue), total costs, net result (sum actual), budget. Show actual vs "
                 "budget by month, costs by account, revenue by account.",
     "make": _finance},
]
BY_ID: Dict[str, Dict[str, Any]] = {t["id"]: t for t in TEMPLATES}


def catalog() -> List[Dict[str, Any]]:
    return [{k: v for k, v in t.items() if k not in ("make", "guidance")} for t in TEMPLATES]


def guidance(template_id: str | None) -> str:
    t = BY_ID.get(template_id or "")
    return t["guidance"] if t else ""


def sample(template_id: str) -> pd.DataFrame:
    t = BY_ID[template_id]
    make: Callable = t["make"]
    return make(np.random.default_rng(sum(map(ord, template_id))))  # stable seed per template
