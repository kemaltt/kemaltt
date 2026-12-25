// Draws the "languages" card for the profile README.
//
// Why not the ready-made card: it only looks at the 100 oldest repositories,
// so anything newer is never counted. This script counts every public
// repository of the account that was pushed to within the last YEARS years,
// so the card follows current work.
//
// Run: GITHUB_TOKEN=... node .github/scripts/languages-card.mjs
// Writes profile/top-langs-dark.svg and profile/top-langs-light.svg.
// On any error it exits without writing, so the previous cards stay.

import { mkdirSync, writeFileSync } from "node:fs";

const LOGIN = process.env.GITHUB_REPOSITORY_OWNER || "kemaltt";
const TOKEN = process.env.GITHUB_TOKEN;
const YEARS = 3; // how far back a repository's last push may be
const MAX_LANGUAGES = 6;
const MIN_SHARE = 0.001; // languages under 0.1 % are left out
const OUT_DIR = "profile";

const THEMES = {
  dark: { bg: "#0D1117", title: "#58A6FF", text: "#C3D1D9", track: "#21262D" },
  light: { bg: "#FFFEFE", title: "#2F80ED", text: "#434D58", track: "#EAEEF2" },
};

const QUERY = `
  query ($login: String!, $after: String) {
    user(login: $login) {
      repositories(
        ownerAffiliations: OWNER
        isFork: false
        privacy: PUBLIC
        first: 100
        after: $after
      ) {
        pageInfo { hasNextPage endCursor }
        nodes {
          pushedAt
          languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name color } }
          }
        }
      }
    }
  }`;

async function fetchRepositories() {
  const repositories = [];
  let after = null;
  do {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        authorization: `bearer ${TOKEN}`,
        "content-type": "application/json",
        "user-agent": "readme-cards",
      },
      body: JSON.stringify({ query: QUERY, variables: { login: LOGIN, after } }),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const body = await response.json();
    if (body.errors?.length) throw new Error(body.errors[0].message);
    const page = body.data?.user?.repositories;
    if (!page) throw new Error(`No repositories found for ${LOGIN}`);
    repositories.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return repositories;
}

function countLanguages(repositories, since) {
  const sizes = new Map();
  for (const repository of repositories) {
    if (new Date(repository.pushedAt) < since) continue;
    for (const edge of repository.languages.edges) {
      const entry = sizes.get(edge.node.name) ?? { color: edge.node.color, size: 0 };
      entry.size += edge.size;
      sizes.set(edge.node.name, entry);
    }
  }
  const total = [...sizes.values()].reduce((sum, entry) => sum + entry.size, 0);
  if (total === 0) throw new Error("No language data in the chosen period");
  return [...sizes.entries()]
    .map(([name, entry]) => ({ name, color: entry.color || "#858585", share: entry.size / total }))
    .filter((language) => language.share >= MIN_SHARE)
    .sort((a, b) => b.share - a.share)
    .slice(0, MAX_LANGUAGES);
}

const escapeXml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

// The card is as tall as the stats card beside it (195), so both are shown at
// the same scale. One row per language: name, share, and a bar.
function drawCard(languages, theme) {
  const width = 300;
  const height = 195;
  const left = 25;
  const barWidth = width - 2 * left;
  const top = 58;
  const gap = Math.min(40, (height - top - 10) / languages.length);
  const percent = (language) => `${(language.share * 100).toFixed(1)}%`;

  const rows = languages
    .map((language, index) => {
      const fill = Math.max(2, language.share * barWidth).toFixed(2);
      return `<g transform="translate(${left}, ${(top + index * gap).toFixed(1)})">
      <circle cx="4" cy="5" r="4" fill="${language.color}"/>
      <text x="14" y="9" class="name">${escapeXml(language.name)}</text>
      <text x="${barWidth}" y="9" class="value" text-anchor="end">${percent(language)}</text>
      <rect x="0" y="14" width="${barWidth}" height="5" rx="2.5" fill="${theme.track}"/>
      <rect x="0" y="14" width="${fill}" height="5" rx="2.5" fill="${language.color}"/>
    </g>`;
    })
    .join("\n    ");

  const label = `Languages, last ${YEARS} years: ${languages
    .map((language) => `${language.name} ${percent(language)}`)
    .join(", ")}`;

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(label)}">
  <title>${escapeXml(label)}</title>
  <style>
    .header { font: 600 18px 'Segoe UI', Ubuntu, Sans-Serif; fill: ${theme.title}; }
    .name { font: 400 11px 'Segoe UI', Ubuntu, Sans-Serif; fill: ${theme.text}; }
    .value { font: 600 11px 'Segoe UI', Ubuntu, Sans-Serif; fill: ${theme.text}; }
  </style>
  <rect x="0.5" y="0.5" rx="4.5" width="${width - 1}" height="${height - 1}" fill="${theme.bg}"/>
  <text x="${left}" y="35" class="header">Languages · last ${YEARS} years</text>
    ${rows}
</svg>
`;
}

async function main() {
  if (!TOKEN) throw new Error("GITHUB_TOKEN is not set");
  const since = new Date();
  since.setFullYear(since.getFullYear() - YEARS);

  const languages = countLanguages(await fetchRepositories(), since);
  mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, theme] of Object.entries(THEMES)) {
    writeFileSync(`${OUT_DIR}/top-langs-${name}.svg`, drawCard(languages, theme));
  }
  console.log(languages.map((l) => `${l.name} ${(l.share * 100).toFixed(1)}%`).join(" · "));
}

main().catch((error) => {
  console.error(`Languages card not updated: ${error.message}`);
  process.exit(1);
});
