class EditorComponents {
  rightBarOpen = $state(false);
  rightBarOption = $state<"layers" | "pages" | "links">("pages");

  toggleRightBar() {
    this.rightBarOpen = !this.rightBarOpen;
  }
}

export const editorComponents = new EditorComponents();
