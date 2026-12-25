#!/usr/bin/env python3
"""Regenerate assets/pr-stats.png from GitHub pull request counts."""

from __future__ import annotations

import json
import math
import os
import urllib.parse
import urllib.request
from pathlib import Path

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

USERNAME = os.environ.get("PR_STATS_USER", "CruxZhou")
REPO_ROOT = Path(__file__).resolve().parents[1]
OUTPUT = REPO_ROOT / "assets" / "pr-stats.png"

BG = "#17121f"
TEXT = "#e6edf3"
MUTED = "#8b949e"
LABEL = "#c9d1d9"
GRID = "#ffffff"
BARS = [
    ("Merged PRs", "merged", "#7c3aed"),
    ("Open PRs", "open", "#1f883d"),
    ("All PRs", "all", "#475569"),
]


def api_get(url: str, token: str | None) -> dict:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CruxZhou-pr-stats-chart",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def search_count(query: str, token: str | None) -> int:
    params = urllib.parse.urlencode({"q": query, "per_page": 1})
    payload = api_get(f"https://api.github.com/search/issues?{params}", token)
    return int(payload["total_count"])


def fetch_counts(token: str | None) -> dict[str, int]:
    return {
        "merged": search_count(f"is:pr author:{USERNAME} is:merged", token),
        "open": search_count(f"is:pr author:{USERNAME} is:open", token),
        "all": search_count(f"is:pr author:{USERNAME}", token),
    }


def rounded_bar(ax, x0: float, y0: float, width: float, height: float, color: str) -> None:
    if height <= 0:
        return
    radius = min(14.0, width / 2, height / 2)
    ax.add_patch(
        FancyBboxPatch(
            (x0, y0),
            width,
            height,
            boxstyle=f"round,pad=0,rounding_size={radius}",
            linewidth=0,
            facecolor=color,
            mutation_aspect=1,
            zorder=3,
        )
    )


def render(counts: dict[str, int]) -> None:
    width, height = 1200, 460
    fig = plt.figure(figsize=(width / 200, height / 200), dpi=200)
    fig.patch.set_alpha(0)
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_xlim(0, width)
    ax.set_ylim(0, height)
    ax.set_facecolor("none")
    ax.axis("off")
    ax.add_patch(
        FancyBboxPatch(
            (8, 8),
            width - 16,
            height - 16,
            boxstyle="round,pad=0,rounding_size=28",
            linewidth=1.5,
            edgecolor="#2e2545",
            facecolor=BG,
            mutation_aspect=1,
            zorder=0,
        )
    )

    left, right = 130.0, width - 80.0
    bottom, top = 92.0, 350.0
    values = [counts[key] for _, key, _ in BARS]
    peak = max(values + [4])
    y_max = math.ceil((peak + 1) / 2) * 2

    for tick in range(0, y_max + 1, 2):
        y = bottom + (top - bottom) * tick / y_max
        ax.plot(
            [left, right],
            [y, y],
            color=GRID,
            alpha=0.08,
            linewidth=0.9,
            solid_capstyle="butt",
        )
        ax.text(left - 16, y, str(tick), color=MUTED, fontsize=9.5, ha="right", va="center", zorder=4)

    slot = (right - left) / len(BARS)
    bar_width = 132.0
    for index, (label, key, color) in enumerate(BARS):
        value = counts[key]
        center = left + slot * (index + 0.5)
        bar_height = (top - bottom) * value / y_max
        rounded_bar(ax, center - bar_width / 2, bottom, bar_width, bar_height, color)
        ax.text(
            center,
            bottom + bar_height + 16,
            str(value),
            color=TEXT,
            zorder=4,
            fontsize=13,
            fontweight="bold",
            ha="center",
            va="bottom",
        )
        ax.text(center, bottom - 30, label, color=LABEL, zorder=4, fontsize=11, ha="center", va="top")

    ax.text(
        width / 2,
        414,
        "GitHub Pull Requests",
        color=TEXT,
        fontsize=14,
        fontweight="bold",
        ha="center",
        va="center",
    )

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUTPUT, dpi=200, transparent=True)
    plt.close(fig)


def main() -> None:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    counts = fetch_counts(token)
    render(counts)
    rel = OUTPUT.relative_to(REPO_ROOT)
    print(f"Updated {rel}: merged={counts['merged']} open={counts['open']} all={counts['all']}")


if __name__ == "__main__":
    main()
