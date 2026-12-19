# Dreameri Dream Intelligence Engine

## Goal

Strengthen the existing Dreameri reading pipeline with structured dream-scene understanding, evidence-aware knowledge retrieval, and repeatable quality evaluation. This is an additive evolution of the current product, not a replacement for its three interpretive lenses or its single-page UI.

## Current architecture (verified in this repository)

- `index.html` owns the experience and constructs the selected-lens reading prompt.
- `supabase/functions/dream-reading/index.ts` guards requests, applies visitor/account quotas, calls OpenAI, and returns the model response.
- The existing reading contract includes a title, school summary, ordered symbols/moments, narrative, mood, signs, and three deep-reading entries.
- Dream Bank, Dream Vault, account/billing, voice, and sleep-story flows already exist.
- Voice transcription is a separate flow and is explicitly out of scope for this upgrade.

## Design principles

1. Preserve the selected interpretive school. A Zhou Gong reading must not silently blend Freud, Jung, or modern psychology.
2. Interpret the whole dream as an event chain, not a bag of isolated nouns.
3. Treat action, object state, direction, transformation, and outcome as first-class retrieval signals.
4. Label evidence internally as exact, near, analogy, or no direct entry. Never invent a traditional source match.
5. Keep traditional folklore, psychological/contextual hypotheses, and verifiable facts distinct.
6. Never turn a dream into a medical diagnosis, certainty about another person's intentions, or a guaranteed prediction.
7. Keep the current response JSON contract backward compatible; add optional fields only and retain all existing required fields.
8. Do not copy third-party repository datasets or texts. Build a separately licensed, provenance-tracked corpus from public-domain or otherwise authorized material.

## Target pipeline

```text
Dream text + waking feeling + selected lens + optional day context
                         |
                         v
              1. Dream scene normalizer
                         |
                         v
        2. Event chain (ordered 1–5 moments)
           actor / object / action / state / direction
           transition / outcome / emotion / uncertainty
                         |
                         v
        3. Lens-aware retrieval
           traditional corpus | psychology references
           personal dream history (only with consent)
                         |
                         v
        4. Evidence adjudication
           exact | near | analogy | no-direct-entry
           source quality kept separate from match quality
                         |
                         v
        5. Selected-lens interpretation
           preserve current output fields and UI
                         |
                         v
        6. Evaluation + optional user feedback
```

## Proposed implementation boundaries

### A. Scene normalizer

Create a small, independently testable module that converts the user's narrative into an ordered scene representation. It should preserve the original wording and mark uncertain details rather than filling gaps. A missing detail may trigger at most one focused clarification when it changes the interpretation materially.

Suggested internal shape:

```json
{
  "moments": [
    {
      "order": 1,
      "actor": "dreamer",
      "objects": ["井水"],
      "actions": ["取水"],
      "states": {"water": "unknown"},
      "direction": "toward_dreamer",
      "transition": null,
      "emotion": "unknown",
      "source_spans": ["我从井里取水"]
    }
  ],
  "uncertainties": ["water_clarity"]
}
```

This is an internal analysis structure, not a new user-facing form.

### B. Knowledge retrieval

Use a curated corpus with explicit metadata: source title, author/translator where applicable, publication/date, rights status, source URL or archive identifier, transcription confidence, and the exact passage. Keep the corpus separate from application code so it can be updated without changing the UI.

Retrieval should combine:
- normalized aliases and traditional/simplified character variants;
- lexical matching for named objects and actions;
- semantic retrieval for paraphrases;
- reranking using actor, action, state, direction, and outcome;
- a strict no-match result when no passage is sufficiently relevant.

Do not ship a copied dictionary from another GitHub repository. Confirm public-domain status and jurisdiction-specific rights before importing source material.

### C. Evidence adjudication

For each candidate passage, calculate two separate assessments:
- **Text/source quality:** provenance, rights, transcription confidence, completeness.
- **Scene match:** object, action, state, direction, actor, and outcome agreement.

A high-quality passage with a weak scene match must not outrank a lower-ranked exact match simply because it shares a popular keyword. Conflicting traditional entries should remain visibly unresolved in the internal result rather than being voted into a single answer.

### D. Lens-aware interpretation

Pass only the selected lens's permitted evidence and instructions to the model. Traditional results may inform the Zhou Gong lens; Freud and Jung should continue using their own existing lens rules. Do not blend sources across lenses.

Keep the current fields consumed by `renderReading()`. Optional metadata can be introduced later, for example:

```json
{
  "interpretationMeta": {
    "sceneCount": 3,
    "evidenceStatus": "near",
    "hasConflictingEntries": false
  }
}
```

The UI should not claim a confidence percentage unless it has been calibrated against a representative evaluation set.

### E. Personal dream patterns

Dream-history analysis is a later opt-in capability. Do not infer a recurring pattern from one dream. Do not use personal dream history in a reading unless the user has knowingly enabled that feature and the relevant records are actually available.

## Rollout plan

### Phase 1 — Foundation (safe first release)
- Add the scene-normalization contract and benchmark fixtures.
- Establish a provenance and rights policy for the corpus.
- Add regression tests for the current reading JSON contract and selected-lens isolation.
- Do not change the UI, billing, auth, Dream Bank, sleep-story, or voice flows.

### Phase 2 — Retrieval
- Add an authorized, versioned traditional corpus.
- Implement lexical + semantic retrieval and evidence adjudication.
- Add a feature flag so retrieval can be evaluated without affecting all production readings.
- Return no-direct-entry when evidence is insufficient.

### Phase 3 — Interpretation integration
- Feed scene chain and vetted evidence into the existing `dream-reading` prompt.
- Preserve the current JSON shape and rendering behavior.
- Add optional, non-breaking evidence metadata only after tests pass.

### Phase 4 — Personal intelligence
- Add opt-in longitudinal pattern analysis using Dream Vault / account data only after data retention, consent, deletion, and privacy behavior are defined.

## Acceptance criteria

- Existing Zhou Gong, Freud, and Jung flows continue to return the fields the UI currently consumes.
- No selected lens receives instructions or source material from another lens.
- Scene order and meaningful state changes are retained.
- Unknown or ambiguous details remain unknown; the system does not hallucinate a match.
- Exact, near, analogy, and no-direct-entry cases are distinguishable in tests.
- Conflicting entries are not resolved by counting positive/negative keywords.
- No migration or production deployment is required for the foundation-only release.
- Voice transcription, account/billing, quotas, and sleep-story behavior remain unchanged.

## Operational note

The current Supabase function returns OpenAI's response and enforces quotas. Keep the new normalizer/retriever deterministic and bounded; do not add a second OpenAI call to every reading by default. Prefer one structured analysis pass within the existing request budget, and measure latency and token cost before enabling retrieval broadly.

## Phase 2 retrieval foundation (2026-12-08)

### Reference repository and rights decision

Reviewed `songgoldenwind-crypto/jiemeng-skills` on its `main` branch, including its root `LICENSE`, `README.md`, source registry, source notes, corpus manifest and commit history. Its repository-level MIT license and README describe the code, Skill instructions, retrieval logic, and original explanations as MIT-licensed. The source notes say the public dictionary is a mechanically converted copy of a user-provided text file; the README describes 951 fragments from traditional dream-omen manuscripts. The Menglin manifest identifies a 1993 edition and a PDF checksum, while the source registry says the expanded corpus comes from source materials users legally hold. These records do not establish rights to redistribute the source text or OCR transcriptions. Dreameri therefore imports no reference-repository corpus text, code, or Skill instructions.

The reviewed reference layout comprises `classical-dictionary.txt`, source notes/registry and a Menglin source manifest. Its commits include adding a private OCR source layer. This provenance is useful as a design pattern, not as evidence of corpus rights. Before adding any historical text, record its specific edition, author/translator, publication date, source URL/locator, checksum, rights status, license and rights basis in `dream_knowledge_sources`.

### Current implementation

- `dream_knowledge_sources` stores provenance and rights metadata; only `rights_status = 'cleared'` rows can be retrieved.
- `dream_knowledge_entries` stores entity, action, state, ordered state-transition, direction and outcome terms, one explicit lens, evidence kind, and bounded content. RLS is enabled with no client policies; the reading Edge Function uses its service role.
- The starter rows are first-party Dreameri heuristics, not traditional quotations or claims. The Zhou Gong lens has no seeded classical entry, so it returns no direct entry until a verified source is separately authorized and added.
- `dream-knowledge.mjs` performs deterministic lexical matching and reports `exact`, `near`, `analogy`, or `no-direct-entry`. Unknown lens values and pending/excluded sources return no match. It does not store user dreams or call an embedding/LLM service.
- Integration is disabled unless `DREAM_KNOWLEDGE_RETRIEVAL_ENABLED=true`. When enabled, it only runs for `kind === 'reading'`, selects rows for the exact `body.theme`, and adds bounded internal context without changing the JSON response schema. Sleep stories, voice, transcription, quotas, billing, account handling, and UI are unchanged.

### Validation

Run the deterministic retrieval benchmarks with `node --test tests/dream-knowledge.test.mjs`. This requires no credentials or database. The SQL migration is not applied to any Supabase environment.
