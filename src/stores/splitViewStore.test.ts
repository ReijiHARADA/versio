import { beforeEach, describe, expect, it } from "vitest";
import { openInFocusedSplitPane, useSplitView } from "./splitViewStore";

const state = () => useSplitView.getState();

describe("split view left tab group", () => {
  beforeEach(() => state().closeSplit());

  it("starts the left group with the paper opened on the left", () => {
    state().openSplit("paper:a");
    expect(state()).toMatchObject({ tab: "paper:a", leftTabs: ["paper:a"] });
  });

  it("adds left tabs only while split, and shows one without dropping the others", () => {
    state().addLeftTab("paper:x");
    expect(state().leftTabs).toEqual([]);
    state().openSplit("paper:a");
    state().addLeftTab("paper:b");
    state().openSplit("paper:b");
    expect(state()).toMatchObject({ tab: "paper:b", leftTabs: ["paper:a", "paper:b"] });
  });

  it("shows a neighbouring left tab when the one on screen leaves, and closes when none is left", () => {
    state().openSplit("paper:a");
    state().addLeftTab("paper:b");
    state().removeLeftTab("paper:a");
    expect(state()).toMatchObject({ tab: "paper:b", leftTabs: ["paper:b"] });
    state().removeLeftTab("paper:b");
    expect(state()).toMatchObject({ tab: null, leftTabs: [] });
  });

  it("removing a hidden left tab keeps the paper on screen", () => {
    state().openSplit("paper:a");
    state().addLeftTab("paper:b");
    state().removeLeftTab("paper:b");
    expect(state()).toMatchObject({ tab: "paper:a", leftTabs: ["paper:a"] });
  });

  it("shows a pinned page on the left without adding it to the left tabs", () => {
    state().showPage("page:/");
    expect(state()).toMatchObject({ tab: "page:/", leftTabs: [] });
    state().removeLeftTab("page:/");
    expect(state()).toMatchObject({ tab: null, leftTabs: [] });
  });

  it("a left tab replaces the page, and the page leaving shows the left tabs again", () => {
    state().openSplit("paper:a");
    state().showPage("page:/inbox");
    expect(state()).toMatchObject({ tab: "page:/inbox", leftTabs: ["paper:a"] });
    state().removeLeftTab("page:/inbox");
    expect(state()).toMatchObject({ tab: "paper:a", leftTabs: ["paper:a"] });
    state().showPage("page:/");
    state().openSplit("paper:a");
    expect(state()).toMatchObject({ tab: "paper:a", leftTabs: ["paper:a"] });
  });
});

describe("sidebar navigation into the focused pane", () => {
  beforeEach(() => state().closeSplit());

  it("leaves navigation to the router when not split", () => {
    expect(openInFocusedSplitPane("/favorites")).toBe(false);
  });

  it("always shows library pages in the left pane while split, and focuses it", () => {
    state().openSplit("paper:a");
    expect(state().focus).toBe("right");
    expect(openInFocusedSplitPane("/favorites")).toBe(true);
    expect(state().tab).toBe("page:/favorites");
    expect(state().focus).toBe("left");
  });

  it("leaves folders to the router unless the left pane has focus", () => {
    state().openSplit("paper:a");
    expect(openInFocusedSplitPane("/project/f1")).toBe(false);
  });

  it("shows library pages, folders and papers in the focused left pane", () => {
    state().openSplit("paper:a");
    state().setFocus("left");
    expect(openInFocusedSplitPane("/trash")).toBe(true);
    expect(state().tab).toBe("page:/trash");
    expect(openInFocusedSplitPane("/project/f1")).toBe(true);
    expect(state().tab).toBe("folder:f1");
    expect(openInFocusedSplitPane("/settings")).toBe(false);
  });

  it("returns focus to the right when the split closes", () => {
    state().openSplit("paper:a");
    state().setFocus("left");
    state().closeSplit();
    expect(state().focus).toBe("right");
  });
});
