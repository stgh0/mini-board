// Store the pen's identity with each stroke. Resolve its shade at draw time,
// so changing the board also works for old slides and undo history.
const lightInk = {
  Black: "#111111", Blue: "#1d5fd1", Red: "#c32434", Green: "#137345", Purple: "#753cc9",
};
const chalk = {
  White: "#ffffff", Blue: "#85caff", Red: "#ff9898", Green: "#87f5a8", Purple: "#dbb6ff",
};

export const boards = {
  White: { background: "#ffffff", grid: "#e8ecf1", major: "#d8dfe8", ink: lightInk },
  Green: { background: "#033f35", grid: "#10564a", major: "#155c4e", ink: chalk },
  Black: { background: "#000000", grid: "#202329", major: "#2b3037", ink: chalk },
};

export function inkColor(board, pen) {
  return board.ink[pen] ?? board.ink.Black ?? board.ink.White;
}
