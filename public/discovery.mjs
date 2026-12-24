// Shared local query ranking. Never send search terms to a model.
const groups = [
  "booking schedule appointment calendar reservation availability scheduling meeting",
  "invoice invoicing billing payment stripe subscription checkout recurring",
  "crm client customer contact lead sales pipeline",
  "task todo kanban project productivity planner planning management",
  "fitness workout gym trainer exercise instructor",
  "dashboard analytics graph chart reporting metrics",
  "chat message messaging conversation support",
  "authentication auth signin login password oauth",
  "photo image picture gallery photography",
  "music sound audio song",
  "website landing portfolio webpage",
  "template boilerplate scaffold starter",
  "automation automate workflow bot",
  "component widget library reusable",
  "collaborate collaboration contribute contributor",
  "budget expense spending finance money",
  "learn course study education teaching",
  "shop ecommerce store marketplace",
  "game gaming play",
  "timer pomodoro focus countdown",
  "habit routine streak",
  "colour color palette",
  "document agreement contract legal signature",
  "realty property housing estate rental",
  "restaurant dining menu food cafe",
  "travel trip itinerary vacation holiday",
  "medicine medical healthcare patient clinic doctor",
  "inventory stock warehouse supplier",
  "reminder notification alert email",
  "shorten shortener url link",
  "translation translate language localization",
  "csv spreadsheet excel table",
  "ai chatbot assistant llm",
  "recruitment hiring applicant candidate job",
  "form questionnaire survey poll feedback",
  "markdown notes note knowledge wiki",
  "collaboration team workspace collaborative",
  "educator teacher lesson school student tutor teaching",
  "freelancer consultant independent contractor",
  "calendar scheduling availability book meeting",
  "task checklist list todo",
].map((g) => g.split(" "));
const ignore = new Set(
  "a an and the for of i me my to in that with can could like want need help find show looking build create make would using on something some which lets allows is it your you we our please app application software tool tools small use as by this into from do used".split(
    " ",
  ),
);
const words = (s) =>
  String(s)
    .toLowerCase()
    .match(/[\p{L}\p{N}+#]+/gu)
    ?.map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)) || [];
export function ranker(raw) {
  const q = raw.trim().toLowerCase().slice(0, 300);
  const remix = /\bremix(able|es)?\b/.test(q),
    open = /\bopen[ -]source\b/.test(q),
    ready = /\bagent[ -]ready\b/.test(q);
  const guestPattern =
    /\b(no signup|no sign.up|without (?:a |an )?(?:login|account|sign.up|signup))\b/;
  const guest = guestPattern.test(q);
  const terms = [
    ...new Set(
      words(
        q
          .replace(guestPattern, "")
          .replace(/\b(remix(able|es)?|open[ -]source|agent[ -]ready)\b/g, ""),
      ).filter((w) => !ignore.has(w)),
    ),
  ].map((w) => [w, groups.filter((g) => g.includes(w)).flat()]);
  return (p) => {
    if (!q) return 1;
    if (
      (remix && !p.source?.remixable) ||
      (open && !p.source?.openSource) ||
      (guest && p.demoInfo?.access !== "guest") ||
      (ready && !p.agentReady)
    )
      return 0;
    const title = [p.title, p.kind, p.creator, p.handle, p.name]
      .join(" ")
      .toLowerCase();
    const all = [
      title,
      p.category,
      p.description,
      p.question,
      p.task,
      p.development?.stack,
      p.development?.services,
      p.source?.license,
      p.source?.repository,
      ...(p.collaboration?.opportunities || []),
    ]
      .join(" ")
      .toLowerCase();
    if (all.includes(q)) return 1000;
    if (!terms.length) return remix || open || ready || guest ? 1 : 0;
    const tokens = new Set(words(all));
    let score = 0;
    for (const [w, related] of terms) {
      if (tokens.has(w) || (w.length > 2 && all.includes(w)))
        score += title.includes(w) ? 8 : 5;
      else if (related.some((x) => tokens.has(x))) score += 2;
    }
    return score;
  };
}
