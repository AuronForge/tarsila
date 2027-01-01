#!/usr/bin/env node
/**
 * Automated Changelog Generator (Conventional Commits -> CHANGELOG.md)
 * Usage:
 *   node scripts/generate-changelog.mjs                  # Updates CHANGELOG.md from git log
 *   node scripts/generate-changelog.mjs --version 0.2.0  # Stamps unreleased commits under v0.2.0
 *   node scripts/generate-changelog.mjs --dry-run        # Prints generated section to stdout
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const CHANGELOG_PATH = path.join(ROOT, "CHANGELOG.md");

const SECTIONS = [
  { types: ["feat"], title: "### ✨ Novidades" },
  { types: ["fix"], title: "### 🐛 Correções" },
  { types: ["security"], title: "### 🔐 Segurança" },
  { types: ["perf"], title: "### ⚡ Performance" },
  { types: ["refactor"], title: "### ♻️ Refatorações" },
  { types: ["docs"], title: "### 📚 Documentação" },
];

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

function getCommits() {
  try {
    const raw = execSync('git log --pretty=format:"%h|%ad|%s" --date=short -n 200', {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!raw) return [];
    return raw.split("\n").map((line) => {
      const [hash, date, ...rest] = line.split("|");
      return { hash, date, subject: rest.join("|") };
    });
  } catch {
    return [];
  }
}

function parseConventional(subject) {
  const m = subject.match(/^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i);
  if (!m) return null;
  return {
    type: m[1].toLowerCase(),
    scope: m[2] || "",
    breaking: Boolean(m[3]),
    description: m[4].trim(),
  };
}

function buildSection(versionLabel, commits) {
  const today = new Date().toISOString().slice(0, 10);
  const grouped = new Map(SECTIONS.map((s) => [s.title, []]));

  for (const c of commits) {
    const parsed = parseConventional(c.subject);
    if (!parsed) continue;
    const sec = SECTIONS.find((s) => s.types.includes(parsed.type));
    if (!sec) continue;
    const scopePrefix = parsed.scope ? `**${parsed.scope}:** ` : "";
    const breakingPrefix = parsed.breaking ? "**[BREAKING]** " : "";
    grouped.get(sec.title).push(`- ${breakingPrefix}${scopePrefix}${parsed.description} (\`${c.hash}\`)`);
  }

  const lines = [`## [${versionLabel}] — ${today}`, ""];
  let hasEntries = false;
  for (const sec of SECTIONS) {
    const items = grouped.get(sec.title);
    if (items.length > 0) {
      hasEntries = true;
      lines.push(sec.title, "", ...items, "");
    }
  }

  if (!hasEntries) {
    return null;
  }
  return lines.join("\n");
}

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const version = getArg("--version") || "Unreleased";
  const commits = getCommits();
  const section = buildSection(version, commits);

  if (!section) {
    console.log("Nenhum commit Conventional Commits encontrado para adicionar ao CHANGELOG.md.");
    return;
  }

  if (dryRun) {
    console.log(section);
    return;
  }

  const header =
    "# Changelog — Tarsila by AuronForge\n\nTodas as mudanças relevantes deste projeto são documentadas neste arquivo seguindo [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Conventional Commits](https://www.conventionalcommits.org/).\n\n";

  let existing = existsSync(CHANGELOG_PATH) ? readFileSync(CHANGELOG_PATH, "utf8") : header;
  const insertAt = existing.indexOf("## [");
  const updated =
    insertAt === -1
      ? `${existing.trimEnd()}\n\n${section}\n`
      : `${existing.slice(0, insertAt)}${section}\n${existing.slice(insertAt)}`;

  writeFileSync(CHANGELOG_PATH, updated, "utf8");
  console.log(`✓ CHANGELOG.md atualizado com a seção [${version}].`);
}

main();
