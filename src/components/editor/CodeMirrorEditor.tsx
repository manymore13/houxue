import { useEffect, useRef } from "react";
import {
  Clipboard,
  Copy,
  FolderOpen,
  FolderTree,
  History,
  Lock,
  Redo2,
  Scissors,
  Search,
  TextSelect,
  Undo2,
  Unlock,
  Wand2,
} from "lucide-react";
import { Annotation, EditorState, Compartment, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
  selectAll,
} from "@codemirror/commands";
import {
  HighlightStyle,
  syntaxHighlighting,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentUnit,
} from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from "@codemirror/search";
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
import { openContextMenu } from "../../stores/contextMenuStore";
import { useEditorStore } from "../../stores/editorStore";
import { useUiStore } from "../../stores/uiStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { extractMarkdownLinkAtPosition, openMarkdownLink } from "../../utils/markdownLinks";
import { isDocContentEqual, normalizeToLf, restoreLineEndings } from "../../utils/eol";
import type { TabItem } from "../../types/models";

const externalSyncAnnotation = Annotation.define<boolean>();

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

// IntelliJ Darcula 经典暗色高亮配色
export const intellijDarculaHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "#CC7832", fontWeight: "500" },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: "#A9B7C6" },
  { tag: [tags.propertyName, tags.attributeName], color: "#9876AA" },
  { tag: [tags.function(tags.variableName), tags.labelName], color: "#FFC66D" },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: "#9876AA" },
  { tag: [tags.definition(tags.name), tags.separator], color: "#A9B7C6" },
  { tag: [tags.typeName, tags.className], color: "#A9B7C6" },
  { tag: [tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: "#6897BB" },
  { tag: [tags.operator, tags.operatorKeyword], color: "#A9B7C6" },
  { tag: [tags.url, tags.escape, tags.regexp, tags.link], color: "#287BDE" },
  { tag: [tags.meta, tags.comment], color: "#808080", fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "700", color: "#E0E0E0" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "#808080" },
  { tag: tags.heading, fontWeight: "700", color: "#FFC66D" },
  { tag: [tags.atom, tags.bool, tags.special(tags.variableName)], color: "#CC7832" },
  { tag: [tags.processingInstruction, tags.string, tags.inserted], color: "#6A8759" },
  { tag: tags.invalid, color: "#FF6B68" },
]);

export const darculaEditorTheme = EditorView.theme(
  {
    "&": {
      backgroundColor: "#2B2B2B",
      color: "#A9B7C6",
    },
    ".cm-content": {
      caretColor: "#BBBBBB",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "#BBBBBB",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "#214283",
    },
    ".cm-activeLine": {
      backgroundColor: "#323232",
    },
    ".cm-gutters": {
      backgroundColor: "#313335",
      color: "#606366",
      borderRight: "1px solid #3C3F41",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#323232",
      color: "#A4A3A3",
    },
  },
  { dark: true },
);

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
  hideLineNumbers?: boolean;
  onRegisterView?: (view: EditorView | null) => void;
  onEditorScroll?: (topLine: number) => void;
}

export function CodeMirrorEditor({
  tab,
  hideLineNumbers = false,
  onRegisterView,
  onEditorScroll,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const stateCacheRef = useRef<Map<string, EditorState>>(new Map());
  const activePathRef = useRef<string>(tab.path);
  const tabEolRef = useRef<"LF" | "CRLF">(tab.eol);
  const saveTimerRef = useRef<number | null>(null);
  const langCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const fontSizeCompartmentRef = useRef(new Compartment());
  const tabSizeCompartmentRef = useRef(new Compartment());
  const wrapCompartmentRef = useRef(new Compartment());
  const lineNumCompartmentRef = useRef(new Compartment());
  const activeLineCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());

  const updateContent = useEditorStore((s) => s.updateContent);
  const updateCursor = useEditorStore((s) => s.updateCursor);
  const saveTab = useEditorStore((s) => s.saveTab);
  const toggleReadOnly = useEditorStore((s) => s.toggleReadOnly);
  const jumpRequest = useEditorStore((s) => s.jumpRequest);
  const setStatusMessage = useUiStore((s) => s.setStatusMessage);

  const theme = useUiStore((s) => s.theme);
  const editorFontFamily = useUiStore((s) => s.editorFontFamily);
  const editorFontSize = useUiStore((s) => s.editorFontSize);
  const editorLineHeight = useUiStore((s) => s.editorLineHeight);
  const tabSize = useUiStore((s) => s.tabSize);
  const wordWrap = useUiStore((s) => s.wordWrap);
  const showLineNumbers = useUiStore((s) => s.showLineNumbers);
  const highlightActiveLineOpt = useUiStore((s) => s.highlightActiveLine);
  const autoSaveDelayMs = useUiStore((s) => s.autoSaveDelayMs);
  const powerSaveMode = useUiStore((s) => s.powerSaveMode);

  activePathRef.current = tab.path;
  tabEolRef.current = tab.eol;

  const scheduleAutoSave = (path: string) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    const ui = useUiStore.getState();
    if (ui.powerSaveMode) return;
    saveTimerRef.current = window.setTimeout(() => {
      void saveTab(path);
    }, ui.autoSaveDelayMs);
  };

  const buildTypographyExt = (fontFamily: string, size: number, lineHeight: number) => {
    const stack =
      fontFamily === "System Monospace"
        ? `ui-monospace, "Cascadia Mono", Consolas, monospace`
        : `"${fontFamily}", "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
    return EditorView.theme({
      "&": {
        fontSize: `${size}px`,
        fontFamily: stack,
      },
      ".cm-content": {
        fontSize: `${size}px`,
        fontFamily: stack,
        lineHeight: String(lineHeight),
      },
      ".cm-line": {
        lineHeight: String(lineHeight),
      },
      ".cm-gutters": {
        fontSize: `${Math.max(10, size - 1)}px`,
        fontFamily: stack,
        lineHeight: String(lineHeight),
      },
    });
  };

  const buildThemeExt = (themeId: string): Extension =>
    themeId === "darcula"
      ? [darculaEditorTheme, syntaxHighlighting(intellijDarculaHighlight)]
      : [syntaxHighlighting(intellijLightHighlight)];

  const buildTabSizeExt = (size: number) => [
    indentUnit.of(" ".repeat(size)),
    EditorState.tabSize.of(size),
  ];

  const buildEditorState = (t: TabItem) => {
    const ui = useUiStore.getState();
    const isLarge = !!t.isLarge;
    return EditorState.create({
      doc: t.content,
      extensions: [
        lineNumCompartmentRef.current.of(
          ui.showLineNumbers && !hideLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
        ),
        activeLineCompartmentRef.current.of(
          ui.highlightActiveLine ? highlightActiveLine() : [],
        ),
        history(),
        ...(isLarge ? [] : [foldGutter(), bracketMatching(), closeBrackets(), highlightSelectionMatches()]),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        tabSizeCompartmentRef.current.of(buildTabSizeExt(ui.tabSize)),
        wrapCompartmentRef.current.of(!isLarge && ui.wordWrap ? EditorView.lineWrapping : []),
        fontSizeCompartmentRef.current.of(
          buildTypographyExt(ui.editorFontFamily, ui.editorFontSize, ui.editorLineHeight),
        ),
        readOnlyCompartmentRef.current.of(EditorState.readOnly.of(!!t.isReadOnly)),
        themeCompartmentRef.current.of(buildThemeExt(ui.theme)),
        langCompartmentRef.current.of(getLanguageExtension(t.name, isLarge)),
        keymap.of([
          ...(isLarge ? [] : [...closeBracketsKeymap, ...foldKeymap]),
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.domEventHandlers({
          mousedown(event, view) {
            if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
            const currentPath = activePathRef.current;
            const lower = currentPath.toLowerCase();
            if (!lower.endsWith(".md") && !lower.endsWith(".markdown")) return false;
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos === null) return false;
            const line = view.state.doc.lineAt(pos);
            const href = extractMarkdownLinkAtPosition(line.text, pos - line.from);
            if (!href) return false;
            event.preventDefault();
            void openMarkdownLink(href, {
              docPath: currentPath,
              rootPath: useWorkspaceStore.getState().rootPath,
            });
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          const path = activePathRef.current;
          if (update.docChanged) {
            const isExternalSync = update.transactions.some(
              (tr) => tr.annotation(externalSyncAnnotation) === true,
            );
            stateCacheRef.current.set(path, update.state);
            if (!isExternalSync) {
              const text = restoreLineEndings(update.state.doc.toString(), tabEolRef.current);
              updateContent(path, text);
              scheduleAutoSave(path);
            }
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
    if (cached && isDocContentEqual(cached.doc.toString(), tab.content)) {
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

  // Dynamically reconfigure CodeMirror compartments when settings or read-only change
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        themeCompartmentRef.current.reconfigure(buildThemeExt(theme)),
        fontSizeCompartmentRef.current.reconfigure(
          buildTypographyExt(editorFontFamily, editorFontSize, editorLineHeight),
        ),
        tabSizeCompartmentRef.current.reconfigure(buildTabSizeExt(tabSize)),
        wrapCompartmentRef.current.reconfigure(
          !tab.isLarge && wordWrap ? EditorView.lineWrapping : [],
        ),
        lineNumCompartmentRef.current.reconfigure(
          showLineNumbers && !hideLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
        ),
        activeLineCompartmentRef.current.reconfigure(
          highlightActiveLineOpt ? highlightActiveLine() : [],
        ),
        readOnlyCompartmentRef.current.reconfigure(
          EditorState.readOnly.of(!!tab.isReadOnly),
        ),
      ],
    });
    stateCacheRef.current.set(tab.path, view.state);
  }, [
    theme,
    editorFontFamily,
    editorFontSize,
    editorLineHeight,
    tabSize,
    wordWrap,
    showLineNumbers,
    hideLineNumbers,
    highlightActiveLineOpt,
    tab.isReadOnly,
    tab.path,
  ]);

  // Listen to menu-driven editor actions (Undo, Redo, Select All, Find)
  useEffect(() => {
    const onEditorAction = (e: Event) => {
      const view = viewRef.current;
      if (!view) return;
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (!action) return;
      view.focus();
      if (action === "undo") undo(view);
      else if (action === "redo") redo(view);
      else if (action === "selectAll") selectAll(view);
      else if (action === "find") openSearchPanel(view);
    };
    window.addEventListener("houxue:editor-action", onEditorAction);
    return () => window.removeEventListener("houxue:editor-action", onEditorAction);
  }, []);

  // Cancel pending auto-save timer if Power Save Mode is toggled on
  useEffect(() => {
    if (powerSaveMode && saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, [powerSaveMode, autoSaveDelayMs]);

  // Sync external updates (e.g., task checkbox click or disk reload) when content differs
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentText = view.state.doc.toString();
    if (!isDocContentEqual(currentText, tab.content)) {
      view.dispatch({
        changes: { from: 0, to: currentText.length, insert: normalizeToLf(tab.content) },
        annotations: externalSyncAnnotation.of(true),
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

  const handleContextMenu = (e: React.MouseEvent) => {
    // On mobile WebViews / mobile layout, let the OS show its native Cut/Copy/Paste
    // floating bar instead of intercepting long-press with a custom menu.
    const mobileAttr = document.documentElement.dataset.mobileLayout;
    if (
      mobileAttr === "portrait" ||
      mobileAttr === "landscape" ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    ) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const view = viewRef.current;
    if (!view) return;

    const sel = view.state.selection.main;
    const hasSelection = !sel.empty;
    const selectedText = hasSelection ? view.state.sliceDoc(sel.from, sel.to) : "";
    const isReadOnly = tab.isReadOnly;

    openContextMenu(e.clientX, e.clientY, [
      {
        label: "Cut",
        shortcut: "Ctrl+X",
        icon: <Scissors size={13} strokeWidth={1.6} />,
        disabled: isReadOnly || !hasSelection,
        onClick: async () => {
          try {
            await navigator.clipboard?.writeText(selectedText);
            view.dispatch({
              changes: { from: sel.from, to: sel.to, insert: "" },
              selection: { anchor: sel.from },
            });
            view.focus();
          } catch {
            // ignore
          }
        },
      },
      {
        label: "Copy",
        shortcut: "Ctrl+C",
        icon: <Copy size={13} strokeWidth={1.6} />,
        disabled: !hasSelection,
        onClick: async () => {
          try {
            await navigator.clipboard?.writeText(selectedText);
            view.focus();
          } catch {
            // ignore
          }
        },
      },
      {
        label: "Paste",
        shortcut: "Ctrl+V",
        icon: <Clipboard size={13} strokeWidth={1.6} />,
        disabled: isReadOnly,
        onClick: async () => {
          try {
            const text = await navigator.clipboard?.readText();
            if (typeof text === "string") {
              const curSel = view.state.selection.main;
              view.dispatch({
                changes: { from: curSel.from, to: curSel.to, insert: text },
                selection: { anchor: curSel.from + text.length },
              });
              view.focus();
            }
          } catch {
            // ignore
          }
        },
      },
      {
        label: "Select All",
        shortcut: "Ctrl+A",
        icon: <TextSelect size={13} strokeWidth={1.6} />,
        onClick: () => {
          selectAll(view);
          view.focus();
        },
      },
      { divider: true },
      {
        label: "Undo",
        shortcut: "Ctrl+Z",
        icon: <Undo2 size={13} strokeWidth={1.6} />,
        disabled: isReadOnly,
        onClick: () => {
          undo(view);
          view.focus();
        },
      },
      {
        label: "Redo",
        shortcut: "Ctrl+Y",
        icon: <Redo2 size={13} strokeWidth={1.6} />,
        disabled: isReadOnly,
        onClick: () => {
          redo(view);
          view.focus();
        },
      },
      { divider: true },
      {
        label: "Find / Replace...",
        shortcut: "Ctrl+F",
        icon: <Search size={13} strokeWidth={1.6} />,
        onClick: () => {
          openSearchPanel(view);
          view.focus();
        },
      },
      {
        label: "Reformat Code",
        shortcut: "Ctrl+Alt+L",
        icon: <Wand2 size={13} strokeWidth={1.6} />,
        disabled: isReadOnly,
        onClick: () => {
          const ts = useUiStore.getState().tabSize;
          void useEditorStore.getState().reformatActiveFile(ts);
        },
      },
      {
        label: isReadOnly ? "Make File Writable" : "Make File Read-Only",
        icon: isReadOnly ? <Unlock size={13} strokeWidth={1.6} /> : <Lock size={13} strokeWidth={1.6} />,
        onClick: () => toggleReadOnly(tab.path),
      },
      { divider: true },
      {
        label: "Copy Path/Reference",
        icon: <Copy size={13} strokeWidth={1.6} />,
        children: [
          {
            label: "Absolute Path",
            onClick: () => {
              void navigator.clipboard?.writeText(tab.path);
              setStatusMessage(`Copied path: ${tab.path}`);
            },
          },
          {
            label: "Path From Content Root",
            onClick: () => {
              void navigator.clipboard?.writeText(tab.relativePath);
              setStatusMessage(`Copied relative path: ${tab.relativePath}`);
            },
          },
          {
            label: "File Name",
            onClick: () => {
              void navigator.clipboard?.writeText(tab.name);
              setStatusMessage(`Copied file name: ${tab.name}`);
            },
          },
        ],
      },
      {
        label: "Select In Project View",
        icon: <FolderTree size={13} strokeWidth={1.6} />,
        onClick: () => {
          useUiStore.getState().setLeftOpen(true);
          void useWorkspaceStore.getState().revealPathInTree(tab.path);
        },
      },
      {
        label: "Open In Explorer",
        icon: <FolderOpen size={13} strokeWidth={1.6} />,
        onClick: () => void backend.revealInExplorer(tab.path),
      },
      {
        label: "Local History...",
        icon: <History size={13} strokeWidth={1.6} />,
        onClick: () => useUiStore.getState().setLocalHistoryVisible(true),
      },
    ]);
  };

  return (
    <div
      onPaste={(e) => void handlePaste(e)}
      onContextMenu={handleContextMenu}
      className="h-full w-full flex flex-col bg-editor"
    >
      {tab.isLarge && (
        <div className="houxue-no-print px-3 py-1 bg-[#FFFBEB] border-b border-[#FDE68A] text-[11px] text-[#92400E] shrink-0">
          Large file ({(tab.size / (1024 * 1024)).toFixed(2)} MB) — lightweight edit mode (syntax highlighting, folding, wrap &amp; local history disabled for performance).
        </div>
      )}
      {tab.isReadOnly && (
        <div className="houxue-no-print px-3 py-1 bg-[#F2F2F2] border-b border-[#D1D1D1] text-[11px] text-[#595959] flex items-center justify-between shrink-0">
          <span>This file is currently in Read-Only mode.</span>
          <button
            type="button"
            onClick={() => toggleReadOnly(tab.path)}
            className="text-[#2675BF] hover:underline font-medium"
          >
            Make Writable
          </button>
        </div>
      )}
      <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden" />
    </div>
  );
}
