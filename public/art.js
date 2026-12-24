export function landscape(c, game = false) {
  const ctx = c.getContext("2d"),
    h = (c.height = 90),
    w = (c.width = game
      ? 160
      : Math.max(180, Math.round((c.offsetWidth / c.offsetHeight) * h)));
  let seed = 5;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function box(x, y, a, b, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), a, b);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 75);
  ["#b19afa", "#d5b6fb", "#ffc6d1", "#ffe5ba"].forEach((v, i) =>
    grad.addColorStop(i / 3, v),
  );
  box(0, 0, w, h, grad);
  for (let i = 0; i < 42; i++) {
    let x = rand() * w,
      y = rand() * 44;
    box(x, y, 1, 1, "#fff");
    if (i % 6 === 0) {
      box(x - 1, y, 3, 1, "white");
      box(x, y - 1, 1, 3, "white");
    }
  }
  for (let i = -16; i <= 16; i++) {
    let r = Math.round(Math.sqrt(270 - i * i));
    box(w * 0.77 - r, 41 + i, 2 * r, 1, "#fff8d6");
  }
  function cloud(x, y, n) {
    for (let i = 0; i < n; i += 2) {
      let size =
        Math.floor(
          Math.sin((i / n) * Math.PI) * (5 + 4 * Math.sin(i / 5) + 2 * rand()),
        ) + 1;
      box(x + i, y - size, 2, size, "#ffe5ee");
      if (size > 3) box(x + i, y - size + 2, 2, size - 2, "#ffd3e6");
    }
    box(x - 6, y + 2, 15, 1, "#ffe7ef");
  }
  cloud(w * 0.55, 27, 48);
  cloud(w * 0.83, 18, 71);
  cloud(w * 0.65, 46, 54);
  cloud(w * 0.43, 39, 35);
  cloud(w - 36, 34, 52);
  function tree(x, y, s, color) {
    box(x, y - s, 1, s, color);
    for (let a = 2; a < s - 1; a++) {
      let r = Math.floor(a * 0.21 * (a % 5 === 0 ? 0.55 : 1));
      box(x - r, y - s + a, 1 + r * 2, 1, color);
    }
  }
  for (let [j, col] of [
    "#c19ae7",
    "#a686df",
    "#886ad0",
    "#654cb5",
    "#47338c",
    "#302369",
  ].entries()) {
    let noise = 0;
    for (let x = 0; x < w; x++) {
      noise = noise * 0.91 + (rand() - 0.5) * 2;
      let u = x - w * 0.77;
      let y =
        53 +
        j * 7 +
        6 * Math.sin(x / 20 + j) +
        4 * Math.cos(x / 10 + 2 * j) +
        noise -
        Math.min(1, Math.abs(u) / 75) * (10 + j) +
        Math.sin(u / 45 - j) * 6;
      if (x > w * 0.78 && j >= 4) y -= Math.max(0, x - w * 0.78) * 0.19;
      box(x, y, 1, 100, col);
      if (j > 1 && rand() < 0.36)
        tree(x, y + 3, Math.floor(4 + rand() * (j - 1) * 3), col);
    }
  }
  for (let i = 0; i < 14; i++) {
    let x = w - i * 4;
    tree(x, 84 - (i % 3), Math.floor(20 + rand() * 28 - i), "#302369");
  }
  if (!game) {
    let fade = ctx.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, "#eae3ff");
    fade.addColorStop(w < 240 ? 0.04 : 0.29, "#eae3ff");
    fade.addColorStop(w < 240 ? 0.4 : 0.64, "#eae3ff00");
    box(0, 0, w, h, fade);
  }
}
export function waves(c) {
  let g = c.getContext("2d");
  c.width = 800;
  c.height = 380;
  for (let j = 0; j < 3; j++)
    for (let n = 0; n < 50; n++) {
      g.beginPath();
      g.strokeStyle = ["#446eff68", "#bb64ff60", "#64e9fb65"][j];
      g.lineWidth = 1.3;
      for (let x = 0; x <= 800; x += 2)
        g.lineTo(
          x,
          190 +
            (65 + n * 0.95) *
              Math.sin(x / 127 + j * 0.68 + n * 0.014) *
              Math.cos(x / 203 + n * 0.018) +
            25 * Math.sin(x / 64 + j + n * 0.013) +
            n * 0.7,
        );
      g.stroke();
    }
}
