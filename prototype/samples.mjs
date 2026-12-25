export function seedSamples(fixtures) {
  // Sample projects belong exclusively to the local design lab.
  const run = (query, ...values) => fixtures.prepare(query).run(...values);
  const samples = [
    [
      "waves",
      "Sonic Bloom",
      "Mix ambient sounds for deep work and relaxation.",
      "Music",
      "Leo Park",
      12,
      128,
      "Which sound would you add to the mix?",
    ],
    [
      "habits",
      "Daymark",
      "A simple, colorful weekly habit tracker.",
      "Productivity",
      "Maya Chen",
      47,
      94,
      "Is it clear how to mark a habit complete?",
    ],
    [
      "timer",
      "Stilltime",
      "A focus timer with peaceful landscapes.",
      "Productivity",
      "Jon Bell",
      11,
      76,
      "How does the timer feel during a work session?",
    ],
    [
      "code",
      "JSON Lens",
      "Format and validate JSON right in your browser.",
      "Developer tools",
      "Ana Costa",
      32,
      65,
      "",
    ],
    [
      "colors",
      "Hue Studio",
      "Generate fresh color palettes in one click.",
      "Design",
      "Finn West",
      53,
      58,
      "Which export formats do you need?",
    ],
    [
      "game",
      "Cloud Hop",
      "A tiny arcade game above the clouds.",
      "Games",
      "Nina Fox",
      5,
      46,
      "",
    ],
  ];
  for (const [
    id,
    title,
    description,
    category,
    name,
    avatar,
    likes,
    question,
  ] of samples) {
    if (fixtures.prepare("SELECT 1 FROM projects WHERE id=?").get(id)) continue;
    run(
      "insert into projects values(?,?,?)",
      id,
      "seed",
      JSON.stringify({
        title,
        description,
        category,
        name,
        avatar,
        likes,
        question,
        visibility: "public",
        sample: true,
      }),
    );
    const ideas = {
      waves: [
        "Add a fireplace loop.",
        "I’d love to save a mix.",
        "Rain and wind work well together.",
      ],
      habits: ["A streak counter would be useful.", "Love the weekly layout."],
      timer: [
        "Could we get a five minute break?",
        "The Start button is easy to spot.",
      ],
      code: ["Add a copy button."],
      colors: ["CSS variables please!", "I would use a Figma export."],
      game: ["The jumps feel quick!"],
    };
    ideas[id].forEach((message, i) =>
      run(
        "insert into comments values(?,?,?)",
        id,
        "seed",
        JSON.stringify({
          message,
          name: ["Ella", "Max", "Jo"][i],
          type: i ? "General" : "Idea",
        }),
      ),
    );
  }
}
