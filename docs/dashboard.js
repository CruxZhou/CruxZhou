"use strict";

const statuses = [
  { key: "merged", label: "Merged", qualifier: "is:merged", color: "#8250df" },
  { key: "open", label: "Open", qualifier: "is:open", color: "#1a7f37" },
  { key: "closed", label: "Closed", qualifier: "is:closed is:unmerged", color: "#cf222e" },
];
const filters = document.querySelector("#filters");
const owner = document.querySelector("#owner");
const repository = document.querySelector("#repository");
const statusFilter = document.querySelector("#status");
const start = document.querySelector("#start-date");
const end = document.querySelector("#end-date");
const message = document.querySelector("#result-message");
const chartElement = document.querySelector("#chart");
const links = document.querySelector("#search-links");

function searchUrl(author, status) {
  const query = ["is:pr", "is:public", `author:${author}`, status.qualifier];
  if (repository.value) query.push(`repo:${repository.value}`);
  else if (owner.value) query.push(`user:${owner.value}`);
  if (start.value && end.value) query.push(`created:${start.value}..${end.value}`);
  else if (start.value) query.push(`created:>=${start.value}`);
  else if (end.value) query.push(`created:<=${end.value}`);
  const params = new URLSearchParams({ q: query.join(" "), type: "pullrequests" });
  return `https://github.com/search?${params}`;
}

function renderLinks(author, bars) {
  const items = bars.map((bar) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = searchUrl(author, bar);
    link.textContent = `${bar.label} on GitHub (${bar.count})`;
    item.append(link);
    return item;
  });
  links.replaceChildren(...items);
  links.hidden = !items.length;
}

async function init() {
  const response = await fetch("./pr-data.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`PR data request failed (${response.status}).`);
  const { author, pullRequests } = await response.json();
  const repositories = [...new Set(pullRequests.map((pr) => pr.repository))].sort();
  const owners = [...new Set(repositories.map((repo) => repo.split("/")[0]))];
  owner.append(...owners.map((name) => new Option(name, name)));
  statusFilter.append(...statuses.map(({ key, label }) => new Option(label, key)));

  function updateRepositories() {
    const selection = repository.value;
    const available = repositories.filter((repo) => !owner.value || repo.startsWith(`${owner.value}/`));
    repository.replaceChildren(
      new Option("All repositories", ""),
      ...available.map((repo) => new Option(repo, repo)),
    );
    if (available.includes(selection)) repository.value = selection;
  }

  let chart;
  if (window.echarts) {
    chartElement.hidden = false;
    chart = echarts.init(chartElement, null, { renderer: "svg" });
    chart.on("click", "series.bar", ({ data }) => window.location.assign(data.url));
    new ResizeObserver(() => {
      if (!chartElement.hidden) chart.resize();
    }).observe(chartElement);
  }

  function render() {
    if (start.value && end.value && start.value > end.value) {
      message.textContent = "The end date must be on or after the start date.";
      chartElement.hidden = true;
      renderLinks(author, []);
      return;
    }

    const counts = { merged: 0, open: 0, closed: 0 };
    for (const pr of pullRequests) {
      if (owner.value && !pr.repository.startsWith(`${owner.value}/`)) continue;
      if (repository.value && pr.repository !== repository.value) continue;
      if (start.value && pr.created < start.value) continue;
      if (end.value && pr.created > end.value) continue;
      counts[pr.status]++;
    }
    const bars = statuses.filter(({ key }) => !statusFilter.value || statusFilter.value === key)
      .map((status) => ({ ...status, count: counts[status.key] }));
    const total = bars.reduce((sum, { count }) => sum + count, 0);
    message.textContent = `${total} matching pull request${total === 1 ? "" : "s"}.`;
    renderLinks(author, bars);
    chartElement.hidden = !chart || !total;
    if (chartElement.hidden) return;
    chartElement.setAttribute("aria-label", bars.map(({ label, count }) => `${label}: ${count}`).join(", "));
    chart.resize();
    chart.setOption({
      animation: false,
      grid: { left: 38, right: 12, top: 24, bottom: 30 },
      tooltip: { trigger: "item", confine: true, formatter: "{b}: {c} PRs" },
      xAxis: { type: "category", data: bars.map(({ label }) => label), axisTick: { show: false } },
      yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: "#eaeef2" } } },
      series: [{
        type: "bar",
        barMaxWidth: 80,
        label: { show: true, position: "top" },
        data: bars.map((bar) => ({
          value: bar.count,
          url: searchUrl(author, bar),
          itemStyle: { color: bar.color, borderRadius: [4, 4, 0, 0] },
        })),
      }],
    });
  }

  filters.addEventListener("submit", (event) => event.preventDefault());
  filters.addEventListener("change", (event) => {
    if (event.target === owner) updateRepositories();
    render();
  });
  updateRepositories();
  document.querySelector("#filter-fields").disabled = false;
  render();
}

init().catch((error) => {
  message.textContent = "Public pull requests could not be loaded. Please try again later.";
  console.error(error);
});
