const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "lg", "log",
  "exp", "asin", "acos", "atan", "sqrt", "nthRoot", "abs", "pi", "e"]);

// Turn LaTeX such as \frac{x^2}{3} into text that math.js understands
export function latexToMath(src) {
  let t = src.replace(/\\left|\\right/g, "").replace(/−/g, "-")
    .replace(/\\[,;:! ]/g, " ").replace(/\\(cdot|times)/g, "*").replace(/\\div/g, "/")
    .replace(/\\pi/g, " pi ").replace(/\\arcsin/g, " asin ")
    .replace(/\\arccos/g, " acos ").replace(/\\arctan/g, " atan ")
    .replace(/\\ln/g, " log ").replace(/\\log/g, " lg ")
    .replace(/\\(sin|cos|tan|cot|sec|csc|exp)/g, " $1 ");
  for (let i = 0; i < 8; i++) {
    t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, "nthRoot($2,$1)")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\^\s*\{([^{}]*)\}/g, "^($1)");
  }
  return t
    .replace(/[{}]/g, (c) => (c === "{" ? "(" : ")"))
    .replace(/\|([^|]*)\|/g, "abs($1)")
    .replace(/(asin|acos|atan|sin|cos|tan|cot|sec|csc|lg|log|exp)(?!\s*\()\s*([a-zA-Z0-9.]+)/g, "$1($2)")
    .replace(/[a-zA-Z]+/g, (w, i, str) => {
      if (FUNCS.has(w)) return w;
      const letters = w.split("").join("*");
      return /^\s*\(/.test(str.slice(i + w.length)) ? letters + "*" : letters;
    })
    .replace(/(^|[^a-zA-Z0-9.])(\d+\.?\d*)\s*\(/g, "$1$2*(")
    .replace(/\)\s*\(/g, ")*(");
}
