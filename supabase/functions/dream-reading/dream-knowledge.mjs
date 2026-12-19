// Deterministic lexical retrieval for the small, provenance-tracked corpus.
// This module is runtime-neutral so the same code can be benchmarked with Node.
export const LENSES = new Set(["zhougong", "freud", "jung"]);
export const MATCH_TIERS = new Set(["exact", "near", "analogy", "no-direct-entry"]);

function normalize(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
}

function includesTerm(text, term) {
  const t = normalize(term);
  return Boolean(t) && (` ${text} `).includes(` ${t} `);
}

function relationMatches(text, terms, { states = false } = {}) {
  return [...new Set((Array.isArray(terms) ? terms : []).map(normalize).filter(Boolean))]
    .filter((term) => {
      if (!includesTerm(text, term)) return false;
      if (!states) return true;
      const index = text.indexOf(` ${term} `);
      const prefix = text.slice(Math.max(0, index - 80), index);
      const uncertain = /(?:do not remember|don't remember|not sure|unsure|can't recall|cannot recall|unclear whether|记不清|不记得|不确定|不清楚)/iu;
      return !uncertain.test(prefix);
    });
}

function orderedStateSequence(text, sequence) {
  const terms = Array.isArray(sequence) ? sequence.map(normalize).filter(Boolean) : [];
  if (!terms.length) return false;
  let cursor = -1;
  for (const term of terms) {
    if (!relationMatches(text, [term], { states: true }).length) return false;
    const index = text.indexOf(` ${term} `, cursor + 1);
    if (index < 0 || index <= cursor) return false;
    cursor = index;
  }
  return true;
}

/** Rank only rows whose lens exactly matches the selected lens. */
export function retrieveDreamKnowledge({ dream, lens, entries, limit = 3 }) {
  if (!LENSES.has(lens) || !String(dream || "").trim()) {
    return { lens: LENSES.has(lens) ? lens : null, status: "no-direct-entry", matches: [] };
  }

  const text = ` ${normalize(dream)} `;
  const ranked = (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && entry.lens === lens && entry.active !== false && entry.rights_status === "cleared")
    .map((entry) => {
      const entity = relationMatches(text, entry.entity_terms);
      const actor = relationMatches(text, entry.actor_terms);
      const recipient = relationMatches(text, entry.recipient_terms);
      const action = relationMatches(text, entry.action_terms);
      const hasStateSequence = Array.isArray(entry.state_sequence) && entry.state_sequence.length > 0;
      const stateMatched = hasStateSequence
        ? orderedStateSequence(text, entry.state_sequence)
        : relationMatches(text, entry.state_terms, { states: true }).length > 0;
      const direction = relationMatches(text, entry.direction_terms);
      const outcome = relationMatches(text, entry.outcome_terms);
      const matched = Number(entity.length > 0) + Number(actor.length > 0) + Number(recipient.length > 0) + Number(action.length > 0) + Number(stateMatched) + Number(direction.length > 0) + Number(outcome.length > 0);
      const expected = [entry.entity_terms, entry.actor_terms, entry.recipient_terms, entry.action_terms, (hasStateSequence ? entry.state_sequence : entry.state_terms), entry.direction_terms, entry.outcome_terms]
        .filter((terms) => Array.isArray(terms) && terms.length).length;
      const score = (entity.length ? 3 : 0) + (actor.length ? 2 : 0) + (recipient.length ? 2 : 0) + (action.length ? 2 : 0) + (stateMatched ? 2 : 0) + (direction.length ? 1 : 0) + (outcome.length ? 1 : 0);
      let tier = "no-direct-entry";
      if (entity.length && expected > 0 && matched >= expected) tier = "exact";
      else if (entity.length && matched >= 2) tier = "near";
      else if (matched > 0) tier = "analogy";
      return { entry, tier, score, matched, expected };
    })
    .filter((row) => row.tier !== "no-direct-entry")
    .sort((a, b) => ({ exact: 0, near: 1, analogy: 2 }[a.tier] - { exact: 0, near: 1, analogy: 2 }[b.tier]) || b.score - a.score || a.entry.entry_key.localeCompare(b.entry.entry_key))
    .slice(0, Math.max(0, Math.min(Number(limit) || 0, 5)));

  return {
    lens,
    status: ranked[0]?.tier || "no-direct-entry",
    matches: ranked.map(({ entry, tier, score }) => ({
      id: entry.id,
      key: entry.entry_key,
      lens,
      tier,
      score,
      evidenceKind: entry.evidence_kind,
      content: entry.content,
      source: entry.source_title,
      sourceUrl: entry.source_url || null,
      rightsStatus: entry.rights_status,
      license: entry.license_id,
      rightsBasis: entry.rights_basis,
    })),
  };
}

export function formatKnowledgeContext(result) {
  if (!result || !LENSES.has(result.lens) || !Array.isArray(result.matches)) return "";
  const lines = result.matches.map((m) =>
    `- [${m.tier}; ${m.evidenceKind}; source=${m.source}; url=${m.sourceUrl || "internal"}; license=${m.license}; rights=${m.rightsStatus}] ${String(m.content || "").slice(0, 1200)} (rights basis: ${String(m.rightsBasis || "").slice(0, 300)})`
  );
  return [
    "\n\n<DREAMERI_CURATED_KNOWLEDGE>",
    `Selected lens: ${result.lens}. Evidence status: ${result.status}.`,
    "These entries are first-party Dreameri heuristics, not classical quotations or validated predictions. Use only within the selected lens; never imply external authority.",
    ...(lines.length ? lines : ["- No direct authorized entry matched this dream; do not invent one."]),
    "</DREAMERI_CURATED_KNOWLEDGE>",
  ].join("\n");
}
