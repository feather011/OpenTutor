## 0. Scope and evaluation baseline

- [x] 0.1 Review this draft with the project owner and agree on the visible opt-in, default project scope and bounded lexical baseline.
- [x] 0.2 Create a deterministic local evaluation corpus and record which passages current sequential reading can and cannot reach. Use synthetic notes and existing auth fixtures. Evidence: `.scratch/mentor-project-resource-search/keyword-baseline.md` (87 paragraphs, 0.10 ms median) plus the prototype `keyword_baseline.py`.

## 1. Retrieval service

- [x] 1.1 Reuse resource ownership, project association and text extraction to enumerate readable candidates in the chosen scope and report scan coverage. Apply the limits before loading all candidate bodies.
- [x] 1.2 Rank paragraphs from the actual user question, with Chinese and technical-term matching, a minimum relevance threshold, stable ordering and result bounds. Preserve original IDs and quotes.
- [x] 1.3 Test current authorization, same-title documents, a late paragraph, query variation, unsupported files and processing limits with retrieval-level evidence.

## 2. Mentor integration

- [x] 2.1 Add visible “按资料回答”, “项目资料” and “已选资料” controls. Preserve resource-detail entry scope, selected IDs and general conversation.
- [x] 2.2 Carry validated scope through send and retry: persist the normalized mode and, for selected scope, the resource IDs recorded at send time on the user message (migration 0017); retry reads them and rechecks current links. Seed the turn's structured citation sink with exactly the ranked excerpts before the model runs; exclude history outside the current scope; reuse the citation expansion endpoint.
- [x] 2.3 Verify no-match, unreadable and partial-coverage states. Reproduce removal, project detachment, wrong-account access and replay against current permissions. Verify Stage 1 direct reading and quiz regressions when available.

## 3. Acceptance

- [x] 3.1 Seed a real-size local corpus and record backend retrieval time, corpus size and coverage. Exercise one cap case and a no-match case. Evidence: `.scratch/mentor-project-resource-search/cap-benchmark.md`.
- [x] 3.2 Run actual Mentor browser tests with the following synthetic corpus. For each case record, in `.scratch/mentor-project-resource-search/acceptance.md`: query, scope, searched file/paragraph ids, partial-coverage flag, the answer text, every citation id, and whether expanding each citation shows the same paragraph. Use the real Agent for at least the late-paragraph and no-evidence journeys.
- [x] 3.3 Run focused and regression checks and strict OpenSpec validation. Record the evidence under `.scratch/mentor-project-resource-search/` (design review and keyword baseline are already there).

| Case | Fixture and question | Acceptance |
| --- | --- | --- |
| Unknown document | One Markdown note has the definition of 特征值 after paragraph 40; other notes have unrelated material. Ask “特征值可以小于零吗？” with project scope and no selection. | The late paragraph appears in the top three and opens from the response. |
| Same title and scoped search | Give a distractor the same title as the answer note and no qualifying body text. Repeat the above question in project scope, then select only the distractor and retry. | Project search returns the answer note and never cites the same-title decoy; selected search returns no qualifying evidence and never cites the excluded note. |
| Chinese and identifier variation | The evidence contains “特征值可以是负数” and a technical identifier such as “SVD”. Ask “会不会有负的特征值？” and query “svd 的缩写是什么？” with a matching expansion in the corpus. | Both return the expected paragraphs despite question-word changes or case differences. |
| Pure paraphrase | For a note containing “荷重”, ask only “能承受多大重量？” with no equivalent terms in adjacent text. | Record whether lexical retrieval misses and verify an honest no-match state if so. Use the outcome as a comparison case for later semantic retrieval. |
| Absent evidence and unreadable documents | Ask a wholly unrelated question in the mixed corpus; repeat in a project containing only PDFs. | The first yields no supporting evidence, the second no readable documents. No verified citation in either. |
| Permission and freshness | Seed exact matching paragraphs in a foreign account, another project and a resource detached after initial use. | No foreign or unlinked text or metadata appears; expanding the historical detached citation reports unavailable. |
| Retry after scope change | Send with selection A, change the session selection to B, refresh, then retry the failed answer. Repeat after detaching A from the project. | The retry still searches A (not B); a detached A is reported unavailable. |

The Stage 1 exercise draft and confirmation tasks proceed using the existing selected-resource contract. The integration owner coordinates shared Mentor files.
