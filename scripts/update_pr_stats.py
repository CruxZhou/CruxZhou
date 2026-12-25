#!/usr/bin/env python3
"""Refresh the README and Dashboard from public GitHub pull requests."""

from __future__ import annotations

import json
import math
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
    "merged": ("Merged", "#8250df", "is:merged"),
    "open": ("Open", "#1a7f37", "is:open"),
    "closed": ("Closed", "#cf222e", "is:closed is:unmerged"),
    "all": ("All PRs", "#475569", ""),
}
PR_LINK = re.compile(
    r"\[!\[PR #(?P<number>\d+) · (?:Open|Merged|Closed)\]"
    r"\((?:assets/pr-badges|https://img\.shields\.io/badge)/[^)]+\)\]"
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


def update_readme(
    readme: str, records: list[dict], token: str | None
) -> tuple[str, dict[Path, str]]:
    statuses = {
        (pr["repository"].lower(), pr["number"]): pr["status"] for pr in records
    }
    badges = {}

    def update_status(match: re.Match) -> str:
        repo, number = match["repo"], int(match["number"])
        key = (repo.lower(), number)
        if key not in statuses:
            pr = api_get(f"/repos/{repo}/pulls/{number}", token)
            statuses[key] = pr_status(pr["state"], pr["merged_at"])
        status = statuses[key]
        label, color, _ = STATS[status]
        badge = Path("assets/pr-badges") / f"{repo.lower()}-{number}.svg"
        badges[badge] = render_badge(number, label, color)
        return f"[![PR #{number} · {label}]({badge})](https://github.com/{repo}/pull/{number})"

    counts = Counter(pr["status"] for pr in records)
    counts["all"] = len(records)
    links = []
    for key, (label, _, qualifier) in STATS.items():
        query = " ".join(filter(None, (search_query(), qualifier)))
        params = urlencode({"q": query, "type": "pullrequests"})
        links.append(
            f'<a href="{SEARCH}?{params.replace("&", "&amp;")}">'
            f'<img width="25%" src="assets/pr-stats/{key}.svg" alt="{label}: {counts[key]}" /></a>'
        )

    chart = '<table><tbody><tr><td width="674">' + "".join(links) + "</td></tr></tbody></table>"
    readme = PR_LINK.sub(update_status, readme)
    readme, blocks = STATS_BLOCK.subn(
        lambda match: f"{match[1]}\n{chart}\n{match[2]}",
        readme,
    )
    if blocks != 1:
        raise RuntimeError("Expected one PR stats block in README.md.")
    return readme, badges


def render_badge(number: int, status: str, color: str) -> str:
    number_width = 16 + 7 * len(str(number))
    status_width = 14 + 6 * len(status)
    width = number_width + status_width
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="22" viewBox="0 0 {width} 22" role="img" aria-label="PR #{number} · {status}">
  <rect x=".5" y=".5" width="{width - 1}" height="21" rx="5" fill="#f6f8fa" stroke="#d8dee4"/>
  <path d="M{number_width} 0H{width - 5}Q{width} 0 {width} 5V17Q{width} 22 {width - 5} 22H{number_width}Z" fill="{color}"/>
  <g font-family="system-ui, sans-serif" font-size="12" font-weight="600" text-anchor="middle">
    <text x="{number_width / 2}" y="15" fill="#24292f">#{number}</text>
    <text x="{number_width + status_width / 2}" y="15" fill="#fff">{status}</text>
  </g>
</svg>
"""


def render_bar(label: str, count: int, total: int, color: str) -> str:
    step = max(1, math.ceil((total + 1) / 4))
    height = 132 * count / (4 * step)
    top = 176 - height
    radius = min(6, height / 2)
    bar = (
        f'<path fill="{color}" d="M50 176V{top + radius:.2f}Q50 {top:.2f} '
        f'{50 + radius:.2f} {top:.2f}H{120 - radius:.2f}Q120 {top:.2f} '
        f'120 {top + radius:.2f}V176Z"/>'
        if count else ""
    )
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="170" height="232" viewBox="0 0 170 232" role="img" aria-label="{label}: {count}">
  <rect width="170" height="232" fill="#fff"/>
  <path d="M0 44H170M0 77H170M0 110H170M0 143H170" stroke="#eaeef2"/>
  <path d="M0 176H170" stroke="#d8dee4"/>
  {bar}
  <rect x="25" y="193" width="120" height="33" rx="16.5" fill="{color}" fill-opacity=".08"/>
  <g font-family="system-ui, sans-serif" text-anchor="middle">
    <text x="85" y="{top - 10:.2f}" font-size="30" font-weight="650" fill="#1f2328">{count:,}</text>
    <text x="85" y="218" font-size="24" font-weight="600" fill="{color}">{label}</text>
  </g>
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
    readme, badges = update_readme(readme_path.read_text(encoding="utf-8"), records, token)
    counts = Counter(pr["status"] for pr in records)
    counts["all"] = len(records)

    for key, (label, color, _) in STATS.items():
        path = REPO_ROOT / "assets" / "pr-stats" / f"{key}.svg"
        write_if_changed(path, render_bar(label, counts[key], len(records), color))
    for path, content in badges.items():
        write_if_changed(REPO_ROOT / path, content)
    write_if_changed(readme_path, readme)
    data = {"author": USERNAME, "pullRequests": records}
    write_if_changed(REPO_ROOT / "docs" / "pr-data.json", json.dumps(data, indent=2) + "\n")
    print(f"Synced {len(records)} public PRs from GitHub.")


if __name__ == "__main__":
    main()
