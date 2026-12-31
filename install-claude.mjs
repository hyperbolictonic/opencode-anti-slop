/**
 * install-claude.mjs — the kit's skills, commands and reviewers, for Claude Code.
 *
 * `.opencode/` stays the one source. This writes the Claude Code form of each
 * file into a staging folder at install time, and the installer copies it like
 * any other kit file, so upgrades still keep local edits. What differs:
 *
 * - Frontmatter is strict YAML: a description containing `: ` must be quoted, or
 *   Claude Code drops the whole block.
 * - Commands live under `/anti-slop:`. `/review` and `/upgrade` are Claude Code's.
 * - A subagent's tool list cannot limit Bash to certain commands, so reviewers get
 *   no Bash at all and the calling session hands them the diff as a file.
 *
 * Zero dependencies.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { GOAT_AGENT } from './install-agents.mjs';
import { DIGEST_INSTRUCTION } from './scripts/anti-slop/context-mode.mjs';

/** Claude Code tools a reviewer may use. All of them only read. */
export const READ_ONLY_TOOLS = 'Read, Grep, Glob';

const NAMESPACE = 'anti-slop';
/** Commands the kit's own skills tell the agent to run; the rest wait for the user to type them. */
const AGENT_MAY_RUN = new Set(['preflight', 'reuse', 'review']);

const HAND_OVER = `
## Handing over in Claude Code

The subagent can read and search files, and has no shell. Before you launch it, run
what it needs here, save the output under \`.anti-slop/\` (gitignored), and give it the
paths: the full \`git diff <base>\` for a review, \`gh issue view\` for an issue, the
\`find-reuse\` output for candidates.
`;

const NO_SHELL = `
In Claude Code you have no shell. Where these instructions name a command, the caller
runs it and gives you the output or a file to read. If you need output you were not
given, say exactly which command is missing; never guess what it would have shown.
`;

/** Text that is only true in OpenCode, and what replaces it. A \`from\` that is not found fails the install tests. */
const REWORDED = {
  'commands/reuse.md': [
    [/Read `reuse\.guruModels`[\s\S]*?must never block\s+the task\./,
      'Launch the `reuse-guru` subagent on its own model: the session model, unless its\nfile sets `model:`. `reuse.guruModels` lists OpenCode models and is not used here.'],
  ],
  'commands/delegate.md': [
    [/- `general` for/, '- `general-purpose` for'],
    [/- `explore` for a bounded lookup or scan \(cheap, free model\)/, '- `Explore` for a bounded lookup or scan (read-only)'],
  ],
};

/** Split a kit file into its description and body. */
function parse(text) {
  const [, front, body] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text) ?? [];
  const description = /^description:\s*(.+)$/m.exec(front ?? '')?.[1].trim();
  if (!description) throw new Error('a kit file has no description');
  return { description, body };
}

/** Frontmatter with every string quoted, so no value can break the YAML. */
function withFrontmatter(fields, body) {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${typeof value === 'string' ? JSON.stringify(value) : value}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

/** Point `/review` and the other kit commands at their Claude Code names. */
export function namespaceCommands(text, names) {
  const longestFirst = [...names].sort((a, b) => b.length - a.length).join('|');
  return text.replace(new RegExp(`(?<![\\w./:-])/(${longestFirst})(?![\\w/.-]*[\\w/-])`, 'g'), `/${NAMESPACE}:$1`);
}

/** The Claude Code form of a model choice, or null when Claude Code cannot run it. */
export function claudeAgentModel(model) {
  const id = model?.replace(/^anthropic\//, '');
  return /^(sonnet|opus|haiku|fable|inherit|claude-[\w.[\]-]+)$/.test(id ?? '') ? id : null;
}

/** One kit file as Claude Code reads it. `kind` is `skills`, `commands` or `agents`. */
export function toClaude(kind, name, text, { commands, model = null }) {
  const { description, body } = parse(text);
  let out = body;
  for (const [from, to] of REWORDED[`${kind}/${name}.md`] ?? []) {
    if (!from.test(out)) throw new Error(`${kind}/${name}.md no longer has the text install-claude.mjs replaces: ${from}`);
    out = out.replace(from, to);
  }
  out = namespaceCommands(out, commands);
  if (kind === 'agents') {
    return withFrontmatter({ name, description, tools: READ_ONLY_TOOLS, ...(model ? { model } : {}) }, `${NO_SHELL}${out}`);
  }
  if (/subagent/.test(out) && /(reviewer|reuse-guru|secure-triage)`/.test(out)) out = `${out.trimEnd()}\n${HAND_OVER}`;
  if (kind === 'skills') return withFrontmatter({ name, description }, out);
  return withFrontmatter({ description, ...(AGENT_MAY_RUN.has(name) ? {} : { 'disable-model-invocation': true }) }, out);
}

/** The always-on rule: what the kit's commands are called here and, unless lean, the component digest. */
function ruleText(commands, mode) {
  const digest = mode === 'lean'
    ? 'Read `docs/COMPONENT_INDEX.md` when a job is genuinely new.'
    : `What already exists in this repo:\n\n@../../${DIGEST_INSTRUCTION}`;
  return `# Anti-slop kit

The kit's commands are \`/${NAMESPACE}:<name>\` in Claude Code: ${[...commands].sort().join(', ')}.
Where \`AGENTS.md\` or a gate's output says \`/review\` or another of these, use that form.
Claude Code's own \`/review\` and \`/upgrade\` are different commands.

${digest}
`;
}

/** Write the Claude Code files to a temporary folder; returns the installer's `files` entries. */
export function stageClaude({ kitRoot, skillDirs, mode, wantReviewer, reviewModel = null, goatModel = null }) {
  const stage = mkdtempSync(path.join(tmpdir(), 'anti-slop-claude-'));
  const source = (kind) => path.join(kitRoot, '.opencode', kind);
  const markdown = (kind) => readdirSync(source(kind)).filter((file) => file.endsWith('.md'));
  const commands = markdown('commands').map((file) => file.replace(/\.md$/, ''));
  const files = [];
  const add = (rel, text) => {
    const src = path.join(stage, rel);
    mkdirSync(path.dirname(src), { recursive: true });
    writeFileSync(src, text);
    files.push({ label: rel, rel, src });
  };
  const convert = (kind, name, file, rel, model) => add(rel, toClaude(kind, name, readFileSync(file, 'utf8'), { commands, model }));

  for (const dir of skillDirs) {
    const name = path.basename(dir);
    convert('skills', name, path.join(dir, 'SKILL.md'), `.claude/skills/${name}/SKILL.md`);
  }
  for (const name of commands) {
    convert('commands', name, path.join(source('commands'), `${name}.md`), `.claude/commands/${NAMESPACE}/${name}.md`);
  }
  for (const file of markdown('agents')) {
    const isGoat = file === GOAT_AGENT;
    if (isGoat ? !goatModel : !wantReviewer) continue;
    const pinned = isGoat ? goatModel : file === 'code-reviewer.md' ? reviewModel : null;
    const model = claudeAgentModel(pinned);
    if (pinned && !model) console.warn(`[warn] Claude Code cannot run ${pinned}: ${file} uses the session model there.`);
    convert('agents', file.replace(/\.md$/, ''), path.join(source('agents'), file), `.claude/agents/${file}`, model);
  }
  add('.claude/rules/anti-slop.md', ruleText(commands, mode));
  return { files, stage };
}

/** Settings a first install adds: filing a public issue asks first, and saving a diff for a reviewer does not. An existing file is left alone. */
export function ensureClaudeSettings(target) {
  const file = path.join(target, '.claude', 'settings.json');
  // `Edit` rules cover the Write tool too; a `Write(...)` path rule does nothing.
  const allow = ['Edit(.anti-slop/**)'];
  if (existsSync(file)) {
    if (!readFileSync(file, 'utf8').includes(allow[0])) {
      console.log(`[note] ${file} left alone. Add "${allow[0]}" to permissions.allow so a review can save its diff without asking.`);
    }
    return;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  const ask = ['Bash(gh issue create *)', 'Bash(gh issue comment *)'];
  writeFileSync(file, `${JSON.stringify({ permissions: { allow, ask } }, null, 2)}\n`);
  console.log(`[ok] ${file} (gh issue create/comment require approval)`);
}

/** The setup steps with the kit's commands under their Claude Code names. */
export function claudeCommandNames(kitRoot) {
  const names = readdirSync(path.join(kitRoot, '.opencode', 'commands')).map((file) => file.replace(/\.md$/, ''));
  return (text) => namespaceCommands(text, names);
}

/** Say what is left to do in Claude Code. */
export function printClaudeSteps(target) {
  const own = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'].filter((name) => existsSync(path.join(target, name)));
  const imported = own.some((name) => /^\s*@(\.\.\/|\.\/)?AGENTS\.md\b/m.test(readFileSync(path.join(target, name), 'utf8')));
  console.log('\nClaude Code: start a new session here and ask it to "load anti-slop-setup and set this repo up".');
  console.log(`             The kit's commands are /${NAMESPACE}:review, /${NAMESPACE}:reuse and so on.`);
  if (own.length > 0 && !imported) {
    console.log(`[note] Claude Code reads ${own[0]} instead of AGENTS.md. Add a line with @AGENTS.md to it, or the block above is never seen.`);
  }
}
