import { it, expect, vi } from "vitest";
import { createDrawingTools } from "../src/skills/DrawingTools";
function setup() {
  let source = "original";
  const elements = [
    { id: "box", type: "rectangle", strokeColor: "#000000" },
    {
      id: "label",
      type: "text",
      text: "Old",
      originalText: "Old",
      width: 100,
      height: 30,
      fontSize: 20,
      fontFamily: 1,
    },
  ];
  let bench = [];
  const ea = {
    getSceneFromFile: async () => ({ elements }),
    getViewElements: () => elements,
    getViewSelectedElements: () => elements.slice(0, 1),
    copyViewElementsToEAforEditing: (els) => {
      bench = structuredClone(els);
    },
    getElement: (id) => bench.find((e) => e.id === id),
    addElementsToView: vi.fn(async () => {
      Object.assign(elements[0], bench[0]);
      source = "saved";
      return true;
    }),
    destroy: vi.fn(),
    style: {},
    measureText: () => ({ width: 50, height: 20 }),
  };
  const file = { path: "Drawing.excalidraw.md", stat: { size: 10 } };
  const view = { file, getViewType: () => "excalidraw" };
  const app = {
    vault: { getFileByPath: () => file, read: async () => source },
    workspace: { getLeavesOfType: () => [{ view }] },
  };
  return {
    app,
    ea,
    setSource: (v: string) => {
      source = v;
    },
    tools: createDrawingTools(
      app as never,
      () => ea as never,
      () => true,
    ),
  };
}
it("reads drawing revisions and selected elements without leaking the whole scene", async () => {
  const { tools } = setup();
  const r = await tools
    .find((t) => t.name === "read_excalidraw")!
    .execute({ path: "Drawing.excalidraw.md", selectedOnly: true });
  expect(r).toMatchObject({ ok: true, value: { elements: [{ id: "box" }] } });
});
it("rejects concurrent file changes before applying any workbench edits", async () => {
  const { tools, ea, setSource } = setup();
  const r = await tools
    .find((t) => t.name === "read_excalidraw")!
    .execute({ path: "Drawing.excalidraw.md" });
  setSource("external");
  const value = r.value;
  expect(
    (
      await tools
        .find((t) => t.name === "edit_excalidraw")!
        .execute({
          path: "Drawing.excalidraw.md",
          expectedRevision: value.revision,
          expectedSceneRevision: value.sceneRevision,
          changes: [{ id: "box", color: "#ff0000" }],
        })
    ).ok,
  ).toBe(false);
  expect(ea.addElementsToView).not.toHaveBeenCalled();
});
it("applies approved colors through isolated EA and verifies actual saved content", async () => {
  const { tools, ea } = setup();
  const read = await tools
    .find((t) => t.name === "read_excalidraw")!
    .execute({ path: "Drawing.excalidraw.md" });
  const r = await tools
    .find((t) => t.name === "edit_excalidraw")!
    .execute({
      path: "Drawing.excalidraw.md",
      expectedRevision: read.value.revision,
      expectedSceneRevision: read.value.sceneRevision,
      changes: [{ id: "box", color: "#ff0000" }],
    });
  expect(r).toMatchObject({ ok: true, value: { saved: true } });
  expect(ea.addElementsToView).toHaveBeenCalledOnce();
});
