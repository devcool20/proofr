import type { Fact } from "./types";

export interface ProjectRecord {
  key: string;
  name: string;
  details: string;
  indices: number[];
}

const action =
  /^(?:I\s+)?(?:built|developed|created|designed|implemented|contributed|improved|shipped|maintained|led|worked|used|automated|integrated|optimized|reduced|increased|deployed)\b/i;
const bullet = /^[•●▪\uf0b7*\-]\s*/;
const linkOnly =
  /^(?:live|github|demo|source code|repo|repository|website|https?:\/\/\S+|[|\s])+$/i;

export function cleanProjectName(value: string) {
  const original = value.trim();
  let context = /github|https?:\/\/|[|·]/i.test(original);
  let result = original
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^[ |·•–—-]+|[ |·•–—-]+$/g, "");
  while (true) {
    const match = result.match(
      /(?:\s*[|·•/–—-]\s*|\s+)(github|live(?:\s+demo)?|demo|source\s+code|repository|repo|website)(?:\s+link)?\s*$/i,
    );
    if (!match || (/^live(?:\s+demo)?$/i.test(match[1]) && !context)) break;
    const next = result.slice(0, match.index).replace(/[ |·•–—-]+$/g, "");
    if (!next) break;
    result = next;
    context = true;
  }
  return result || original;
}

function isHeading(value: string) {
  const text = value.trim();
  const name = cleanProjectName(text);
  return (
    !!text &&
    !bullet.test(text) &&
    !action.test(text) &&
    !/[.:;!?]$/.test(text) &&
    !linkOnly.test(text) &&
    (/^[A-Z0-9]/.test(name) || /github|https?:\/\/|[|·]/i.test(text)) &&
    name.length <= 150 &&
    name.split(/\s+/).length <= 8 &&
    !/^(?:self[- ]hosted|a |an |the |this |that |using |with |supports |provides )/i.test(
      name,
    )
  );
}

export function groupProjects(facts: Fact[]): ProjectRecord[] {
  const records: ProjectRecord[] = [];
  let current: ProjectRecord | undefined;
  facts.forEach((fact, index) => {
    if (fact.category !== "project") return;
    if (fact.project_key || fact.project_name) {
      const key = fact.project_key || `named-${fact.project_name}`;
      current = records.find((record) => record.key === key);
      if (!current) {
        current = {
          key,
          name: fact.project_name || "",
          details: "",
          indices: [],
        };
        records.push(current);
      }
      current.indices.push(index);
      if (
        fact.value.trim() &&
        fact.value.trim() !== current.name &&
        !linkOnly.test(fact.value.trim())
      ) {
        current.details += (current.details ? "\n" : "") + fact.value;
      }
      return;
    }
    // Older profiles store headings and bullet points as independent facts.
    // Split only a clear leading heading, then keep following details with it.
    const boundary = fact.value.search(/[\n•●▪\uf0b7]/);
    const first =
      boundary > 0 ? fact.value.slice(0, boundary).trim() : fact.value.trim();
    let detail = fact.value;
    if (isHeading(first)) {
      current = {
        key: `legacy-${index}`,
        name: cleanProjectName(first),
        details: "",
        indices: [],
      };
      records.push(current);
      detail = boundary > 0 ? fact.value.slice(boundary).trim() : "";
    }
    if (!current) {
      current = { key: `legacy-${index}`, name: "", details: "", indices: [] };
      records.push(current);
    }
    current.indices.push(index);
    if (detail.trim() && !linkOnly.test(detail.trim()))
      current.details += (current.details ? "\n" : "") + detail;
  });
  return records;
}

function detailChunks(value: string): string[] {
  const chunks: string[] = [];
  for (const line of value.split("\n")) {
    let remaining = line.trim();
    while (remaining.length > 500) {
      const space = remaining.lastIndexOf(" ", 500);
      const split = space > 0 ? space : 500;
      chunks.push(remaining.slice(0, split));
      remaining = remaining.slice(split).trimStart();
    }
    if (remaining) chunks.push(remaining);
  }
  return chunks;
}

export function updateProject(
  facts: Fact[],
  record: ProjectRecord,
  name: string,
  details: string,
) {
  const values = detailChunks(details);
  if (!values.length) values.push(name.trim());
  const replacement: Fact[] = values.map((value) => ({
    category: "project",
    value,
    evidence: value || "Manual entry",
    origin: "manual",
    project_name: name.trim() || null,
    project_key: record.key,
  }));
  const removed = new Set(record.indices);
  return facts.flatMap((fact, index) =>
    index === record.indices[0]
      ? replacement
      : removed.has(index)
        ? []
        : [fact],
  );
}
