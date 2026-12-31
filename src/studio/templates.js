export function knit(back, color, tee) {
  const c = document.createElement("canvas");
  c.width = 1100;
  c.height = 1480;
  const g = c.getContext("2d");
  g.scale(2, 2);
  g.lineWidth = 1.65;
  const [r, gChannel, b] = color
    .slice(1)
    .match(/../g)
    .map((x) => Number.parseInt(x, 16));
  g.strokeStyle =
    r * 0.299 + gChannel * 0.587 + b * 0.114 < 110 ? "#ebedf0" : "#45474d";
  g.lineJoin = "round";
  function line(d, w = 1.65, fill = false) {
    const p = new Path2D(d);
    g.lineWidth = w;
    if (fill) {
      g.fillStyle = color;
      g.fill(p);
    }
    g.stroke(p);
  }
  if (tee) {
    line(
      "M191 66 Q275 82 359 66 L453 102 546 278 445 323 401 244 412 665 Q275 683 138 665 L149 244 105 323 4 278 97 102 Z",
      2.2,
      true,
    );
    line(
      back ? "M202 70 Q275 116 348 70" : "M202 70 C210 173 340 173 348 70",
      1.8,
    );
    line(
      back ? "M191 66 Q275 139 359 66" : "M191 66 C195 198 355 198 359 66",
      1.8,
    );
    line("M97 102 Q118 222 149 244 M453 102 Q432 222 401 244");
    g.setLineDash([4, 3]);
    for (const y of [0, 5]) {
      g.save();
      g.translate(0, y);
      line("M12 263 L113 307 M538 263 L437 307 M139 644 Q275 662 411 644", 1);
      g.restore();
    }
    return c;
  }
  function mirror(fn) {
    fn();
    g.save();
    g.translate(550, 0);
    g.scale(-1, 1);
    fn();
    g.restore();
  }
  function rib(x, y, width, h) {
    line(
      "M" +
        x +
        " " +
        y +
        "q" +
        width / 2 +
        " 5 " +
        width +
        " 0q-6 " +
        h / 2 +
        " 0 " +
        h +
        "q-" +
        width / 2 +
        " 6 -" +
        width +
        " 0q6 -" +
        h / 2 +
        " 0 -" +
        h +
        "Z",
      1.65,
      true,
    );
    for (let i = 4; i < width - 2; i += 4) {
      let u = x + i,
        v = y + 2 + 2 * Math.sin((Math.PI * i) / width);
      line(
        "M" +
          u +
          " " +
          v +
          "q" +
          (3 - (6 * i) / width) +
          " " +
          h / 2 +
          " 0 " +
          (h - 4),
        0.65,
      );
    }
  }
  line(
    "M160 69Q73 72 69 216L129 425Q133 481 142 502H408Q417 481 421 425L481 216Q477 72 390 69Z",
    1.65,
    true,
  );
  mirror(() => {
    line(
      "M163 67Q96 68 79 133C40 257 -11 566 24 647Q53 656 90 647C112 596 118 508 135 464Q117 398 117 271Q112 163 190 100",
      1.7,
      true,
    );
    line(
      "M125 455Q98 414 91 358M109 444L58 403M43 641L32 568M65 643L79 584M177 493L148 451M196 490L157 351",
      0.85,
    );
    g.setLineDash([3, 5]);
    line("M109 280Q101 162 182 95", 1);
    g.setLineDash([]);
    for (let i = 0; i < 9; i++) {
      let x = 101 + 54 * (1 - i / 9) ** 2,
        y = 119 + i * 16;
      line("M" + x + " " + y + "l5 8m-6 -2l7 -4", 1);
    }
    rib(23, 647, 70, 76);
    line("M22 723q35 8 72 0l2 6q-36 10-76 0z", 1.4, true);
  });
  rib(140, 501, 270, 85);
  line("M140 586q135 7 270 0l2 6q-135 7-274 0z", 1.4, true);
  if (back) {
    line("M133 18Q275 3 417 18Q432 124 275 201Q118 124 133 18Z", 1.8, true);
    line("M275 24V200M134 30Q275 15 416 30");
  } else {
    line("M134 21Q275 5 416 21L411 74Q275 143 139 74Z", 1.7, true);
    line("M275 25V98M138 32Q275 16 412 32");
    mirror(() => {
      line(
        "M134 21Q158 55 275 88V136Q166 116 128 73Q121 51 134 21Z",
        1.7,
        true,
      );
      line("M129 51Q166 91 275 108", 1.1);
    });
    line("M262 88h26v505h-26z", 1.7, true);
    for (const y of [99, 125, 153, 227, 301, 375, 449, 523, 571]) {
      g.beginPath();
      g.arc(275, y, 7, 0, 7);
      g.stroke();
      line("M272 159l6 6m-6 0l6-6".replace("159", y - 3), 1.4);
    }
    line("M381 576l16 -2 2 22 -16 2z", 1.4, true);
  }
  g.save();
  g.clip(
    new Path2D(
      back
        ? "M133 18Q275 3 417 18L416 30Q275 15 134 30Z"
        : "M134 21Q275 5 416 21L412 32Q275 16 138 32Z",
    ),
  );
  for (let x = 130; x < 420; x += 4) line("M" + x + " 5v30", 0.7);
  g.restore();
  return c;
}
