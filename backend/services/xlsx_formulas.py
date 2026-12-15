"""Fill in formula results that an .xlsx file does not store.

An .xlsx cell with a formula normally also stores the last computed result, and that is what
pandas reads. Files written by scripts and libraries (and Google's export of an Excel file that was
uploaded to Drive) often store only the formula, so the column reads as empty. This module computes
those cells with a small evaluator covering arithmetic, comparisons, text joins, percentages, cell
ranges and common functions. Anything it does not understand stays empty, as before.

Formulas are parsed with openpyxl's tokenizer and evaluated by walking the tokens; nothing is
passed to Python's eval.
"""
from __future__ import annotations

import io
import math
from datetime import date, datetime
from typing import Any, Callable, Dict, List, Optional, Tuple

import openpyxl
from openpyxl.formula.tokenizer import Token, Tokenizer
from openpyxl.utils.cell import range_boundaries

MAX_FORMULA_CELLS = 200_000


class _XlError(Exception):
    """An Excel error value (#DIV/0!, #VALUE!, ...): IFERROR can catch it."""


class _Unsupported(Exception):
    """A formula this evaluator cannot compute: the cell stays empty."""


# ---------------------------------------------------------------------------
# Parsing: tokens -> tree
# ---------------------------------------------------------------------------
class _Parser:
    def __init__(self, formula: str):
        tok = Tokenizer(formula)
        self.items = [t for t in tok.items if t.type != Token.WSPACE]
        self.i = 0

    def peek(self) -> Optional[Token]:
        return self.items[self.i] if self.i < len(self.items) else None

    def take(self) -> Token:
        t = self.peek()
        if t is None:
            raise _Unsupported("unexpected end")
        self.i += 1
        return t

    def parse(self):
        node = self.cmp()
        if self.peek() is not None:
            raise _Unsupported("trailing tokens")
        return node

    def _infix(self, ops, nxt):
        node = nxt()
        while (t := self.peek()) is not None and t.type == Token.OP_IN and t.value in ops:
            self.take()
            node = ("op", t.value, node, nxt())
        return node

    def cmp(self):
        return self._infix(("=", "<>", "<", ">", "<=", ">="), self.concat)

    def concat(self):
        return self._infix(("&",), self.add)

    def add(self):
        return self._infix(("+", "-"), self.mul)

    def mul(self):
        return self._infix(("*", "/"), self.pow)

    def pow(self):
        return self._infix(("^",), self.unary)

    def unary(self):
        t = self.peek()
        if t is not None and t.type == Token.OP_PRE:
            self.take()
            inner = self.unary()
            return ("neg", inner) if t.value == "-" else inner
        return self.postfix()

    def postfix(self):
        node = self.primary()
        while (t := self.peek()) is not None and t.type == Token.OP_POST and t.value == "%":
            self.take()
            node = ("pct", node)
        return node

    def primary(self):
        t = self.take()
        if t.type == Token.OPERAND:
            if t.subtype == Token.NUMBER:
                return ("lit", float(t.value))
            if t.subtype == Token.TEXT:
                return ("lit", t.value[1:-1].replace('""', '"'))
            if t.subtype == Token.LOGICAL:
                return ("lit", t.value.upper() == "TRUE")
            if t.subtype == Token.RANGE:
                return ("ref", t.value)
            raise _Unsupported(t.value)
        if t.type == Token.FUNC and t.subtype == Token.OPEN:
            name, args = t.value[:-1].upper(), []
            if self.peek() is not None and self.peek().type == Token.FUNC and self.peek().subtype == Token.CLOSE:
                self.take()
                return ("fn", name, args)
            while True:
                args.append(self.cmp())
                nt = self.take()
                if nt.type == Token.SEP and nt.subtype == Token.ARG:
                    continue
                if nt.type == Token.FUNC and nt.subtype == Token.CLOSE:
                    return ("fn", name, args)
                raise _Unsupported("bad function call")
        if t.type == Token.PAREN and t.subtype == Token.OPEN:
            node = self.cmp()
            close = self.take()
            if close.type != Token.PAREN:
                raise _Unsupported("missing )")
            return node
        raise _Unsupported(f"token {t.type}")


# ---------------------------------------------------------------------------
# Evaluation
# ---------------------------------------------------------------------------
def _num(v: Any) -> float:
    if v is None or v == "":
        return 0.0
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, (datetime, date)):
        raise _Unsupported("date arithmetic")
    try:
        return float(str(v).strip())
    except ValueError:
        raise _XlError("#VALUE!")


def _text(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _flat(values: List[Any]) -> List[Any]:
    out: List[Any] = []
    for v in values:
        out.extend(v if isinstance(v, list) else [v])
    return out


def _nums(values: List[Any]) -> List[float]:
    # Like Excel: in ranges only real numbers count; direct arguments are converted.
    return [float(v) for v in _flat(values) if isinstance(v, (int, float)) and not isinstance(v, bool)]


def _round(x: float, digits: float, mode: str) -> float:
    d = int(digits)
    f = 10.0 ** d
    if mode == "up":
        return math.copysign(math.ceil(abs(x) * f - 1e-9) / f, x)
    if mode == "down":
        return math.copysign(math.floor(abs(x) * f + 1e-9) / f, x)
    return math.copysign(math.floor(abs(x) * f + 0.5) / f, x)  # half away from zero, like Excel


def _div(a: float, b: float) -> float:
    if b == 0:
        raise _XlError("#DIV/0!")
    return a / b


_FUNCS: Dict[str, Callable[[List[Any]], Any]] = {
    "SUM": lambda a: sum(_nums(a)),
    "AVERAGE": lambda a: _div(sum(_nums(a)), len(_nums(a))),
    "MIN": lambda a: min(_nums(a), default=0.0),
    "MAX": lambda a: max(_nums(a), default=0.0),
    "COUNT": lambda a: float(len(_nums(a))),
    "COUNTA": lambda a: float(sum(1 for v in _flat(a) if v not in (None, ""))),
    "ROUND": lambda a: _round(_num(a[0]), _num(a[1]) if len(a) > 1 else 0, "half"),
    "ROUNDUP": lambda a: _round(_num(a[0]), _num(a[1]) if len(a) > 1 else 0, "up"),
    "ROUNDDOWN": lambda a: _round(_num(a[0]), _num(a[1]) if len(a) > 1 else 0, "down"),
    "INT": lambda a: float(math.floor(_num(a[0]))),
    "ABS": lambda a: abs(_num(a[0])),
    "MOD": lambda a: _num(a[0]) - _num(a[1]) * math.floor(_div(_num(a[0]), _num(a[1]))),
    "SQRT": lambda a: math.sqrt(_num(a[0])) if _num(a[0]) >= 0 else (_ for _ in ()).throw(_XlError("#NUM!")),
    "POWER": lambda a: _num(a[0]) ** _num(a[1]),
    "NOT": lambda a: not bool(_num(a[0])),
    "CONCATENATE": lambda a: "".join(_text(v) for v in _flat(a)),
    "CONCAT": lambda a: "".join(_text(v) for v in _flat(a)),
    "LEN": lambda a: float(len(_text(a[0]))),
    "UPPER": lambda a: _text(a[0]).upper(),
    "LOWER": lambda a: _text(a[0]).lower(),
    "TRIM": lambda a: " ".join(_text(a[0]).split()),
    "LEFT": lambda a: _text(a[0])[: int(_num(a[1])) if len(a) > 1 else 1],
    "RIGHT": lambda a: (lambda s, n: s[-n:] if n else "")(_text(a[0]), int(_num(a[1])) if len(a) > 1 else 1),
    "MID": lambda a: _text(a[0])[int(_num(a[1])) - 1: int(_num(a[1])) - 1 + int(_num(a[2]))],
}


class _Book:
    def __init__(self, formulas_wb, values_wb, sheet_title: str):
        self.f = formulas_wb
        self.v = values_wb
        self.sheet = sheet_title
        self.memo: Dict[Tuple[str, str], Any] = {}
        self.active: set = set()

    def _split(self, ref: str) -> Tuple[str, str]:
        if "!" in ref:
            sheet, addr = ref.rsplit("!", 1)
            sheet = sheet.strip("'").replace("''", "'")
        else:
            sheet, addr = self.sheet, ref
        if sheet not in self.f.sheetnames:
            raise _Unsupported("unknown sheet")
        return sheet, addr.replace("$", "")

    def cell(self, sheet: str, addr: str) -> Any:
        key = (sheet, addr)
        if key in self.memo:
            return self.memo[key]
        fcell = self.f[sheet][addr]
        stored = self.v[sheet][addr].value
        if stored is None and isinstance(fcell.value, str) and fcell.value.startswith("="):
            if key in self.active:
                raise _Unsupported("circular reference")
            self.active.add(key)
            try:
                result = self.formula(fcell.value, sheet)
            finally:
                self.active.discard(key)
        else:
            result = stored
        self.memo[key] = result
        return result

    def formula(self, text: str, sheet: str) -> Any:
        previous, self.sheet = self.sheet, sheet
        try:
            return self.eval(_Parser(text).parse())
        finally:
            self.sheet = previous

    def ref(self, ref: str) -> Any:
        sheet, addr = self._split(ref)
        if ":" not in addr:
            return self.cell(sheet, addr)
        min_col, min_row, max_col, max_row = range_boundaries(addr)
        if None in (min_col, min_row, max_col, max_row):
            ws = self.f[sheet]
            min_col, min_row = min_col or 1, min_row or 1
            max_col, max_row = max_col or ws.max_column, max_row or ws.max_row
        if (max_col - min_col + 1) * (max_row - min_row + 1) > 100_000:
            raise _Unsupported("range too large")
        from openpyxl.utils import get_column_letter
        return [self.cell(sheet, f"{get_column_letter(c)}{r}")
                for r in range(min_row, max_row + 1) for c in range(min_col, max_col + 1)]

    def eval(self, node) -> Any:
        kind = node[0]
        if kind == "lit":
            return node[1]
        if kind == "ref":
            return self.ref(node[1])
        if kind == "neg":
            return -_num(self.eval(node[1]))
        if kind == "pct":
            return _num(self.eval(node[1])) / 100.0
        if kind == "op":
            op, a, b = node[1], self.eval(node[2]), self.eval(node[3])
            if isinstance(a, list) or isinstance(b, list):
                raise _Unsupported("array arithmetic")
            if op == "&":
                return _text(a) + _text(b)
            if op in ("=", "<>", "<", ">", "<=", ">="):
                if isinstance(a, str) or isinstance(b, str):
                    x, y = _text(a).lower(), _text(b).lower()
                else:
                    x, y = _num(a), _num(b)
                return {"=": x == y, "<>": x != y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y}[op]
            x, y = _num(a), _num(b)
            if op == "+":
                return x + y
            if op == "-":
                return x - y
            if op == "*":
                return x * y
            if op == "/":
                return _div(x, y)
            if op == "^":
                return x ** y
            raise _Unsupported(op)
        if kind == "fn":
            name, args = node[1], node[2]
            # Lazy functions: only the chosen branch is evaluated.
            if name == "IF":
                cond = self.eval(args[0])
                if isinstance(cond, str):
                    raise _XlError("#VALUE!")
                if bool(_num(cond)):
                    return self.eval(args[1]) if len(args) > 1 else True
                return self.eval(args[2]) if len(args) > 2 else False
            if name == "IFERROR":
                try:
                    return self.eval(args[0])
                except (_XlError, ZeroDivisionError, OverflowError):
                    return self.eval(args[1])
            if name in ("AND", "OR"):
                vals = [bool(_num(v)) for v in _flat([self.eval(a) for a in args])]
                return all(vals) if name == "AND" else any(vals)
            fn = _FUNCS.get(name)
            if fn is None:
                raise _Unsupported(name)
            return fn([self.eval(a) for a in args])
        raise _Unsupported(kind)


def fill_missing_formula_values(data: bytes) -> Optional[bytes]:
    """Return a copy of the .xlsx with computed results in formula cells that store none.

    Only the first sheet (the one pandas reads) is filled. Returns None when nothing needed
    filling, or when the file cannot be processed, so the caller keeps the original bytes.
    """
    if data[:4] != b"PK\x03\x04":
        return None
    try:
        wb_f = openpyxl.load_workbook(io.BytesIO(data), data_only=False)
        wb_v = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    except Exception:
        return None
    ws_f = wb_f.worksheets[0]
    ws_v = wb_v[ws_f.title]
    todo = [c.coordinate for row in ws_f.iter_rows() for c in row
            if isinstance(c.value, str) and c.value.startswith("=") and ws_v[c.coordinate].value is None]
    if not todo or len(todo) > MAX_FORMULA_CELLS:
        return None
    book = _Book(wb_f, wb_v, ws_f.title)
    filled = 0
    for addr in todo:
        try:
            value = book.cell(ws_f.title, addr)
        except (_XlError, _Unsupported, ZeroDivisionError, OverflowError, ValueError, TypeError, RecursionError):
            continue
        if isinstance(value, list):
            continue
        if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
            continue
        if isinstance(value, float) and value.is_integer() and abs(value) < 2 ** 53:
            value = int(value)
        ws_v[addr].value = value
        filled += 1
    if not filled:
        return None
    out = io.BytesIO()
    wb_v.save(out)
    return out.getvalue()
