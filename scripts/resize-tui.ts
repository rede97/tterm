// Run inside a TTerm tab: bun scripts/resize-tui.ts
// Prints a machine-readable TTERM_RESIZE record and redraws a full-grid frame
// whenever the containing PTY reports a size change. Press q to leave.

import { emitKeypressEvents } from "node:readline";

interface Size {
  cols: number;
  rows: number;
}

const output = process.stdout;
const input = process.stdin;
let sequence = 0;
let previous: (Size & { time: number }) | null = null;

function currentSize(): Size {
  return { cols: output.columns || 80, rows: output.rows || 24 };
}

function lineAt(row: number, text: string): string {
  return `\x1b[${row};1H${text}`;
}

function draw(event: "start" | "resize"): void {
  const { cols, rows } = currentSize();
  const time = Date.now();
  if (event === "resize" && previous?.cols === cols && previous.rows === rows) return;
  if (event === "resize") sequence += 1;

  const record = {
    seq: sequence,
    time,
    cols,
    rows,
    intervalMs: previous ? time - previous.time : 0,
  };
  const marker = `TTERM_RESIZE ${JSON.stringify(record)}`;
  output.write("\x1b[2J");

  if (cols < 32 || rows < 6) {
    output.write(lineAt(1, marker.slice(0, cols)));
    output.write(`\x1b[${rows};${cols}H+`);
  } else {
    const horizontal = `+${"-".repeat(cols - 2)}+`;
    output.write(lineAt(1, horizontal));
    for (let row = 2; row < rows; row += 1) {
      output.write(lineAt(row, `|${" ".repeat(cols - 2)}|`));
    }
    output.write(lineAt(rows, horizontal));

    const content = (row: number, text: string) => {
      const visible = text.slice(0, cols - 4);
      output.write(lineAt(row, `| ${visible.padEnd(cols - 4)} |`));
    };
    content(2, marker);
    content(3, `Size: ${cols}x${rows}`);
    content(4, `Event: ${event}; sequence: ${sequence}; interval: ${record.intervalMs}ms`);
    content(5, "Press q to exit. Change font size or switch tabs to resize.");
  }

  output.write("\x1b[H");
  previous = { cols, rows, time };
}

function exit(): void {
  if (input.isTTY) input.setRawMode(false);
  input.pause();
  output.write("\x1b[0m\x1b[?25h\x1b[?1049l");
  process.exit(0);
}

emitKeypressEvents(input);
if (input.isTTY) input.setRawMode(true);
input.on("keypress", (key: string) => {
  if (key === "q" || key === "\u0003") exit();
});
input.resume();
output.on("resize", () => draw("resize"));
output.write("\x1b[?1049h\x1b[?25l");
draw("start");
