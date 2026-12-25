#!/usr/bin/env python3
"""Refresh the README and Dashboard from public GitHub pull requests."""

from __future__ import annotations

import json
import os
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

USERNAME = os.environ.get("PR_STATS_USER", "CruxZhou")
REPO_ROOT = Path(__file__).resolve().parents[1]
API = "https://api.github.com"
SEARCH = "https://github.com/search"
STATS = {
    "all": ("All PRs", "#475569", ""),
    "merged": ("Merged PRs", "#8250df", "is:merged"),
    "open": ("Open PRs", "#1a7f37", "is:open"),
    "closed": ("Closed PRs", "#cf222e", "is:closed is:unmerged"),
}
PR_LINK = re.compile(
    r"\[PR #(?P<number>\d+) · (?:Open|Merged|Closed)\]"
    r"\(https://github\.com/(?P<repo>[\w.-]+/[\w.-]+)/pull/(?P=number)\)"
)
STATS_BLOCK = re.compile(
    r"(<!-- PR stats start -->\n).*?(\n<!-- PR stats end -->)", re.DOTALL
)


def api_get(path: str, token: str | None) -> dict:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CruxZhou-pr-stats",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = Request(f"{API}{path}", headers=headers)
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def search_query() -> str:
    return f"is:pr is:public author:{USERNAME}"


def pr_status(state: str, merged_at: str | None) -> str:
    if merged_at:
        return "merged"
    if state in {"open", "closed"}:
        return state
    raise ValueError(f"Unknown pull request state: {state}")


def fetch_pull_requests(token: str | None) -> list[dict]:
    records = {}
    total = None
    for page in range(1, 11):
        params = urlencode({
            "q": search_query(),
            "sort": "created",
            "order": "asc",
            "per_page": 100,
            "page": page,
        })
        result = api_get(f"/search/issues?{params}", token)
        if result["incomplete_results"] or result["total_count"] > 1000:
            raise RuntimeError("GitHub Search did not return a complete public PR result set.")
        if total is None:
            total = result["total_count"]
        elif total != result["total_count"]:
            raise RuntimeError("GitHub Search results changed during pagination.")
        for item in result["items"]:
            repository = item["repository_url"].split("/repos/", 1)[1]
            number = item["number"]
            records[repository.lower(), number] = {
                "repository": repository,
                "number": number,
                "created": item["created_at"][:10],
                "status": pr_status(item["state"], item["pull_request"]["merged_at"]),
            }
        if len(records) == total:
            return [records[key] for key in sorted(records)]
    raise RuntimeError("GitHub Search returned a different number of PRs than expected.")


def update_readme(readme: str, records: list[dict], token: str | None) -> str:
    statuses = {
        (pr["repository"].lower(), pr["number"]): pr["status"] for pr in records
    }

    def update_status(match: re.Match) -> str:
        repo, number = match["repo"], int(match["number"])
        key = (repo.lower(), number)
        if key not in statuses:
            pr = api_get(f"/repos/{repo}/pulls/{number}", token)
            statuses[key] = pr_status(pr["state"], pr["merged_at"])
        return (
            f"[PR #{number} · {statuses[key].title()}]"
            f"(https://github.com/{repo}/pull/{number})"
        )

    counts = Counter(pr["status"] for pr in records)
    counts["all"] = len(records)
    links = []
    for key, (label, _, qualifier) in STATS.items():
        query = " ".join(filter(None, (search_query(), qualifier)))
        params = urlencode({"q": query, "type": "pullrequests"})
        links.append(
            f"[![{label}: {counts[key]}](assets/pr-stats/{key}.svg)]({SEARCH}?{params})"
        )

    readme = PR_LINK.sub(update_status, readme)
    readme, blocks = STATS_BLOCK.subn(
        lambda match: f"{match[1]}\n" + "\n\n".join(links) + f"\n{match[2]}",
        readme,
    )
    if blocks != 1:
        raise RuntimeError("Expected one PR stats block in README.md.")
    return readme


def render_bar(label: str, count: int, total: int, color: str) -> str:
    fill = 350 * count / total if total else 0
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="680" height="56" viewBox="0 0 680 56" role="img" aria-label="{label}: {count}">
  <rect x="0.5" y="0.5" width="679" height="55" rx="8" fill="#fff" stroke="#d8dee4"/>
  <g font-family="system-ui, sans-serif" font-size="29" font-weight="600" fill="#1f2328">
    <text x="20" y="38">{label}</text>
    <text x="660" y="38" text-anchor="end">{count:,}</text>
  </g>
  <rect x="235" y="22" width="350" height="12" rx="6" fill="#eaeef2"/>
  <rect x="235" y="22" width="{fill:.2f}" height="12" rx="6" fill="{color}"/>
</svg>
"""


def write_if_changed(path: Path, content: str) -> None:
    if path.exists() and path.read_bytes() == content.encode("utf-8"):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def main() -> None:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    records = fetch_pull_requests(token)
    readme_path = REPO_ROOT / "README.md"
    readme = update_readme(readme_path.read_text(encoding="utf-8"), records, token)
    counts = Counter(pr["status"] for pr in records)
    counts["all"] = len(records)

    for key, (label, color, _) in STATS.items():
        path = REPO_ROOT / "assets" / "pr-stats" / f"{key}.svg"
        write_if_changed(path, render_bar(label, counts[key], len(records), color))
    write_if_changed(readme_path, readme)
    data = {"author": USERNAME, "pullRequests": records}
    write_if_changed(REPO_ROOT / "docs" / "pr-data.json", json.dumps(data, indent=2) + "\n")
    print(f"Synced {len(records)} public PRs from GitHub.")


if __name__ == "__main__":
    main()
