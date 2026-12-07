import { useEffect, useRef } from "react";
import { EditorState, Compartment, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  HighlightStyle,
  syntaxHighlighting,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentUnit,
} from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { tags } from "@lezer/highlight";
import { markdown } from "@codemirror/lang-markdown";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { rust } from "@codemirror/lang-rust";
import { python } from "@codemirror/lang-python";

import { backend } from "../../services/backend";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import type { TabItem } from "../../types/models";

// IntelliJ Light 经典高亮配色
export const intellijLightHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "#0033B3", fontWeight: "500" },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: "#080808" },
  { tag: [tags.propertyName, tags.attributeName], color: "#871094" },
  { tag: [tags.function(tags.variableName), tags.labelName], color: "#00627A" },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: "#871094" },
  { tag: [tags.definition(tags.name), tags.separator], color: "#080808" },
  { tag: [tags.typeName, tags.className], color: "#000000" },
  { tag: [tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: "#1750EB" },
  { tag: [tags.operator, tags.operatorKeyword], color: "#080808" },
  { tag: [tags.url, tags.escape, tags.regexp, tags.link], color: "#006DCC" },
  { tag: [tags.meta, tags.comment], color: "#8C8C8C", fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700", color: "#080808" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "#6C707E" },
  { tag: tags.heading, fontWeight: "700", color: "#0033B3" },
  { tag: [tags.atom, tags.bool, tags.special(tags.variableName)], color: "#0033B3" },
  { tag: [tags.processingInstruction, tags.string, tags.inserted], color: "#067D17" },
  { tag: tags.invalid, color: "#C93B3B" },
]);

function getLanguageExtension(filename: string, isLarge: boolean): Extension {
  if (isLarge) return [];
  const lower = filename.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return markdown();
  if (lower.endsWith(".ts")) return javascript({ typescript: true });
  if (lower.endsWith(".tsx")) return javascript({ typescript: true, jsx: true });
  if (lower.endsWith(".js")) return javascript();
  if (lower.endsWith(".jsx")) return javascript({ jsx: true });
  if (lower.endsWith(".json")) return json();
  if (lower.endsWith(".yml") || lower.endsWith(".yaml")) return yaml();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return html();
  if (lower.endsWith(".css")) return css();
  if (lower.endsWith(".rs")) return rust();
  if (lower.endsWith(".py")) return python();
  return [];
}

interface Props {
  tab: TabItem;
  onRegisterView?: (view: EditorView | null) => void;
  onEditorScroll?: (topLine: number) => void;
}

export function CodeMirrorEditor({ tab, onRegisterView, onEditorScroll }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const stateCacheRef = useRef<Map<string, EditorState>>(new Map());
  const activePathRef = useRef<string>(tab.path);
  const saveTimerRef = useRef<number | null>(null);
  const langCompartmentRef = useRef(new Compartment());

  const updateContent = useEditorStore((s) => s.updateContent);
  const updateCursor = useEditorStore((s) => s.updateCursor);
  const saveTab = useEditorStore((s) => s.saveTab);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  activePathRef.current = tab.path;

  const scheduleAutoSave = (path: string) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void saveTab(path);
    }, 1000);
  };

  const buildEditorState = (t: TabItem) => {
    return EditorState.create({
      doc: t.content,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentUnit.of("  "),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        syntaxHighlighting(intellijLightHighlight),
        langCompartmentRef.current.of(getLanguageExtension(t.name, t.isLarge)),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          const path = activePathRef.current;
          if (update.docChanged) {
            const text = update.state.doc.toString();
            updateContent(path, text);
            stateCacheRef.current.set(path, update.state);
            scheduleAutoSave(path);
          }
          if (update.selectionSet) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            updateCursor(path, line.number, head - line.from + 1);
          }
        }),
      ],
    });
  };

  // Mount single EditorView once
  useEffect(() => {
    if (!containerRef.current) return;

    const initialState = buildEditorState(tab);
    stateCacheRef.current.set(tab.path, initialState);

    const view = new EditorView({
      state: initialState,
      parent: containerRef.current,
    });
    viewRef.current = view;
    onRegisterView?.(view);

    const scroller = view.scrollDOM;
    const handleScroll = () => {
      if (!onEditorScroll) return;
      const topOffset = scroller.scrollTop;
      const block = view.lineBlockAtHeight(topOffset);
      const line = view.state.doc.lineAt(block.from).number;
      onEditorScroll(line);
    };
    scroller.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      void useEditorStore.getState().saveTab(activePathRef.current);
      onRegisterView?.(null);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch active tab state smoothly without destroying DOM
  useEffect(() => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const view = viewRef.current;
    if (!view) return;

    const cached = stateCacheRef.current.get(tab.path);
    if (cached && cached.doc.toString() === tab.content) {
      if (view.state !== cached) {
        view.setState(cached);
      }
    } else {
      const next = buildEditorState(tab);
      stateCacheRef.current.set(tab.path, next);
      view.setState(next);
    }

    // Prune cache to 10 entries
    if (stateCacheRef.current.size > 10) {
      const firstKey = stateCacheRef.current.keys().next().value;
      if (firstKey && firstKey !== tab.path) {
        stateCacheRef.current.delete(firstKey);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.path]);

  // Sync external updates (e.g., task checkbox click or disk reload) when content differs
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentText = view.state.doc.toString();
    if (currentText !== tab.content) {
      view.dispatch({
        changes: { from: 0, to: currentText.length, insert: tab.content },
      });
      stateCacheRef.current.set(tab.path, view.state);
    }
  }, [tab.content, tab.path]);

  // Handle jump-to-line requests (Outline, Search, Preview click)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpRequest || jumpRequest.path !== tab.path) return;
    const lineCount = view.state.doc.lines;
    const clampedLine = Math.max(1, Math.min(jumpRequest.line, lineCount));
    const lineInfo = view.state.doc.line(clampedLine);
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: "start", yMargin: 24 }),
    });
    view.focus();
  }, [jumpRequest, tab.path]);

  // Paste image directly into Markdown documents
  const handlePaste = async (e: React.ClipboardEvent) => {
    const isMd =
      tab.name.toLowerCase().endsWith(".md") || tab.name.toLowerCase().endsWith(".markdown");
    if (!isMd) return;
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find((it) => it.type.startsWith("image/"));
    if (!imgItem) return;
    e.preventDefault();

    const file = imgItem.getAsFile();
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      try {
        const relPath = await backend.savePastedImage(tab.path, dataUrl);
        const view = viewRef.current;
        if (view) {
          const pos = view.state.selection.main.head;
          const insertText = `![](${relPath})`;
          view.dispatch({
            changes: { from: pos, to: pos, insert: insertText },
            selection: { anchor: pos + insertText.length },
          });
          setStatusMessage(`Saved pasted image: ${relPath}`);
        }
      } catch (err) {
        setStatusMessage(`Failed to save pasted image: ${String(err)}`);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div onPaste={(e) => void handlePaste(e)} className="h-full w-full flex flex-col bg-editor">
      {tab.isLarge && (
        <div className="px-3 py-1 bg-[#FFFBEB] border-b border-[#FDE68A] text-[11px] text-[#92400E] shrink-0">
          File exceeds 2 MB ({(tab.size / (1024 * 1024)).toFixed(2)} MB) — syntax highlighting disabled for performance.
        </div>
      )}
      <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden" />
    </div>
  );
}
