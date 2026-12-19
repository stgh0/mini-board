// One line per example, in the same LaTeX format as the verified exports.
// Start with similar-looking expressions that have different meanings.
export const prompts = [
  "x+1=y", "xx+1=y", "x^{2}+1=y", "x+11=y", "x+1=7",
  "7+8=15", "22-9=13", "6\\times7=42", "81\\div9=9", "0.5+0.25=0.75",
  "2x+3=11", "3x-4=8", "5-2x=1", "y=2x-3", "x+y=10",
  "2(x+1)=8", "3a+2b=12", "4x<20", "x\\ge-2", "|x-3|=5",
  "\\frac{1}{2}+\\frac{1}{3}=\\frac{5}{6}", "\\frac{x+1}{2}=4", "y=\\frac{1}{x}",
  "\\frac{a}{b}=\\frac{c}{d}", "\\sqrt{49}=7", "\\sqrt{x+4}=3",
  "2^{3}=8", "x^{-1}=\\frac{1}{x}", "a_{1}+a_{2}=5", "10^{2}=100",
  "x^{2}=1+x", "x^{2}-5x+6=0", "(x+2)^{2}=9", "a^{2}+b^{2}=c^{2}",
  "x^{2}+y^{2}=25", "y=x^{3}-x", "A=\\pi r^{2}", "C=2\\pi r",
  "y=\\sin(x)", "\\cos(0)=1", "\\tan\\theta=1", "\\sin^{2}x+\\cos^{2}x=1",
  "\\log_{2}8=3", "\\ln(e)=1", "e^{0}=1", "\\lim_{x\\rightarrow0}x=0",
  "\\frac{d}{dx}x^{2}=2x", "\\int_{0}^{1}xdx=\\frac{1}{2}",
  "\\sum_{i=1}^{3}i=6", "\\begin{vmatrix}2&3\\\\1&1\\end{vmatrix}=-1",
];

export function remainingPrompts(samples) {
  const done = new Set(samples.filter(s => s.verified === true).map(s => s.label));
  return prompts.filter(p => !done.has(p));
}
