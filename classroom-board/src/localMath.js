// ?url keeps the classic browser bundles intact and includes them in dist/assets.
import mathJaxUrl from "mathjax/es5/tex-svg-full.js?url";
import mathJsUrl from "mathjs/lib/browser/math.js?url";
import nerdamerUrl from "nerdamer/all.min.js?url";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error("Could not load " + src));
    document.head.appendChild(script);
  });
}

async function loadTypesetting() {
  window.MathJax = {
    startup: { typeset: false },
    // Keep TeX input from requesting extra scripts or menu extensions at runtime.
    tex: { packages: { "[-]": ["require", "autoload"] } },
    options: { enableMenu: false },
  };
  await loadScript(mathJaxUrl);
  await window.MathJax.startup.promise;
  document.head.appendChild(window.MathJax.svgStylesheet());
}

export async function loadLocalMath() {
  // A missing local asset should not lock the teacher out of the drawing canvas.
  const results = await Promise.allSettled([
    loadTypesetting(), loadScript(mathJsUrl), loadScript(nerdamerUrl),
  ]);
  for (const result of results) {
    if (result.status === "rejected") console.error(result.reason);
  }
}
