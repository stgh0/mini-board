import { PDFDocument, rgb, pushGraphicsState, popGraphicsState, setLineCap,
  setLineJoin, setLineWidth, setStrokingColor, moveTo, lineTo, stroke,
  LineCapStyle, LineJoinStyle, setDashPattern, setGraphicsState } from "pdf-lib";
import { layoutPage } from "./notesDocument.js";

function color(hex) {
  const value = parseInt(hex.slice(1), 16);
  return rgb((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

export async function createNotes(lesson, options, pages, graph, onProgress) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(options.title);
  pdf.setCreator("Mini-Board");
  for (const [number, index] of pages.entries()) {
    onProgress(number + 1);
    // Prepare a single page at a time to limit memory use on smaller boards.
    const { width, height, background, lines, images } = await layoutPage(lesson, options, index, graph);
    const page = pdf.addPage([width, height]);
    page.drawRectangle({ x: 0, y: 0, width, height, color: color(background) });
    page.pushOperators(pushGraphicsState(), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round));
    let highlightState;
    for (const line of lines) {
      if (line.opacity || line.dash) page.pushOperators(pushGraphicsState());
      if (line.opacity) {
        // All highlights on a page share one PDF stroke-opacity resource.
        highlightState ??= page.node.newExtGState("Highlight", pdf.context.obj({ Type: "ExtGState", CA: line.opacity }));
        page.pushOperators(setGraphicsState(highlightState));
      }
      if (line.dash) page.pushOperators(setDashPattern(line.dash, 0));
      const first = line.points[0];
      page.pushOperators(setStrokingColor(color(line.color)), setLineWidth(line.weight),
        moveTo(first.x, height - first.y));
      for (const p of line.points) page.pushOperators(lineTo(p.x, height - p.y));
      page.pushOperators(stroke());
      if (line.opacity || line.dash) page.pushOperators(popGraphicsState());
    }
    page.pushOperators(popGraphicsState());
    for (const item of images) {
      const image = await pdf.embedPng(item.image.toDataURL("image/png"));
      page.drawImage(image, { x: item.x, y: height - item.y - item.height, width: item.width, height: item.height });
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return new Blob([await pdf.save()], { type: "application/pdf" });
}
