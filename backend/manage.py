"""Admin commands.

    python backend/manage.py list-workspaces
    python backend/manage.py set-plan <workspace-id> <free|pro|agency>
    python backend/manage.py run-jobs          # one scheduler tick (refresh, reports, e-mail)
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from sqlalchemy import func, select, update  # noqa: E402

import audit  # noqa: E402
import db  # noqa: E402
import plans  # noqa: E402


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    cmd = argv[0]
    if cmd == "list-workspaces":
        W, M = db.workspaces, db.workspace_members
        with db.engine.connect() as c:
            rows = c.execute(select(W.c.id, W.c.name, W.c.plan, W.c.personal, func.count(M.c.user_id))
                             .join(M, M.c.workspace_id == W.c.id).group_by(W.c.id).order_by(W.c.created_at)).all()
        for r in rows:
            print(f"{r[0]}  {r[2]:<7} members={r[4]:<3} {'(personal) ' if r[3] else ''}{r[1]}")
        return 0
    if cmd == "set-plan" and len(argv) == 3 and argv[2] in plans.PLANS:
        with db.engine.begin() as c:
            n = c.execute(update(db.workspaces).where(db.workspaces.c.id == argv[1]).values(plan=argv[2])).rowcount
            if n:
                audit.record("billing.admin_set_plan", workspace_id=argv[1], detail={"plan": argv[2]}, conn=c)
        print("Plan updated." if n else "Workspace not found.")
        return 0 if n else 1
    if cmd == "run-jobs":
        from services import scheduler

        print(scheduler.run_once())
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
