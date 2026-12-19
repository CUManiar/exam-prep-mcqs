# Subjective Paper Evaluation & Mini-Test Rules

UPSC Prep Hub supports both full-length Mains simulations (FLT / SLT) and mini / topic-clarification subjective unit tests with flexible paper-setter marks.

## 1. Variable Per-Question Marks & Word Limits

Paper setters control marks on a per-question basis (`1`, `2`, `5`, `10`, `15`, `20`, or decimal values like `2.5`) instead of assuming uniform `totalMarks / totalQuestions` splits.

### Markdown Tags

- Bracket tags: `[Subject: Sociology | Topic: Suicide | Marks: 2 | Words: 20]`
- Inline parenthetical / trailing marks: `(1 mark)`, `[5 Marks]`, `— 10 marks`
- Question word limits down to 1 word: `(20 words)`, `[Words: 10]`, `word limit: 150`
- Header metadata (before the first `---`):
  - `TEST SCOPE: unit` (`full` | `sectional` | `unit`)
  - `OVERALL DASHBOARD: Exclude` (`Include` / `Exclude` or `true` / `false`)

### How AI Evaluation Calibrates by Marks

- **1–2 mark micro-questions**: Expect a single accurate keyword, definition, formula, thinker name, or one concise statement. Full marks (`1/1`, `2/2`) are awarded when accurate without penalizing for lacking Mains essay structure.
- **3–6 mark short analytical answers**: Grade 2–4 direct points and conceptual precision proportional to marks.
- **7–20 mark Mains analytical questions**: Grade directive coverage (`Discuss`, `Critically Examine`, etc.), sub-part balance, empirical examples, and Demand/Content/Structure/Presentation.

## 2. How to Submit Subjective Answer Booklets (Rules to Avoid Mis-Evaluation)

1. Write clear question numbers (`Q1`, `Q2`...) in the left margin matching the paper's exact numbering.
2. Keep each answer separated and group all sub-parts (`a`, `b`, etc.) under their parent question number.
3. Upload legible, upright, well-lit pages in order:
   - Single **PDF** booklet works with **Google Gemini**, **OpenAI**, and **Anthropic**.
   - **JPG / PNG / WebP page photos** work with all providers including **Groq Cloud**.
4. Do not leave missing or out-of-order pages when an answer spans multiple sheets.
5. Match your answer depth to the paper setter's question marks badge and word limit displayed on each question card.

## 3. Overall Subjective Dashboard Inclusion Flag

- Mini or topic-clarification unit tests can still be evaluated, saved, and reviewed without skewing your overall Mains dashboard averages (`avgPct`, `bestPct`, trajectory chart, and MCQ/Subjective progress aggregates).
- **In UI**:
  - Toggle **Count marks in Overall Subjective Evaluation Dashboard** inside the Answer Booklet submission modal before finalizing, or later in the Review scorecard (`ReviewScoreHero`), or in **Papers -> Edit Paper**.
  - Excluded tests remain listed in History and Recent Activity with an `Excluded from overall stats` badge.

## 4. MCP Support

- `get_paper_import_spec`: returns canonical allowed fields, enums (`category`, `examType`, `subjectiveScope`, `cutoffType`), Markdown tag grammar, validation rules, and JSON examples. Always inspect before importing.
- `preview_import_paper` / `commit_import_paper`: strictly rejects unknown keys, `category`/`examType` mismatches, question-count mismatches, subjective MCQ options, and `maxMarks` sum mismatches; accepts `subjectiveScope` (`"full" | "sectional" | "unit"`), `includeInSubjectiveDashboard` (`boolean`), and per-question `questions[].maxMarks` & `questions[].wordLimit`. Total marks automatically sums `maxMarks` when `totalMarks` is omitted, and mini-test durations scale sensibly instead of forcing 180 minutes.
- `get_attempt_detail`: returns each question's resolved `maxMarks`, `wordLimit`, `subjectiveScope`, `includeInSubjectiveDashboard`, and `submissionRules`.
- `grade_attempt_questions`: resolves each question's true paper-setter `maxMarks` cleanly before grading or recalculating attempt totals.
- `record_attempt`: accepts `includeInSubjectiveDashboard` (`boolean`).
- `set_subjective_dashboard_inclusion`: toggles `includeInSubjectiveDashboard` on any existing subjective attempt without deleting it.
- `get_progress_summary`: reports overall score totals alongside `subjectiveOverallDashboard` computed strictly from `includeInSubjectiveDashboard !== false` attempts.
