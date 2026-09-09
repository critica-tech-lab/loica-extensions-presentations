import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

/**
 * Cosmetic-only ProseMirror plugin: paints the raw markdown token (`#`, `>`,
 * `-`, `1.`) that a plain-text markdown editor (iA Writer/Presenter) shows
 * next to its WYSIWYG-styled content. Loica's editor is ProseMirror — a
 * heading is a real structural node, there's no literal `#` character in the
 * document to reveal — so these are *widget* decorations: painted text, not
 * real document content. They can't be selected or deleted as characters;
 * editing still happens through the normal PM commands (Cmd+1 for a heading,
 * etc). That's the ceiling of what's possible without swapping the editor
 * for a plain-text engine (see PresentationEditorImpl.tsx's "No CodeMirror"
 * comment for why that's a bigger, separate decision).
 *
 * Wired in only for the presentations doc type, via ProseMirrorEditor's
 * `editorPlugins` prop — no host changes required.
 */
export function rawMarkdownTokensPlugin(_ctx: { docId: string }): unknown[] {
  return [
    new Plugin({
      props: {
        decorations(state) {
          return buildDecorations(state.doc, state.schema);
        },
      },
    }),
  ];
}

function tokenWidget(text: string) {
  return () => {
    const span = document.createElement("span");
    span.textContent = text;
    span.className = "pm-raw-token";
    span.setAttribute("contenteditable", "false");
    return span;
  };
}

function buildDecorations(doc: any, schema: any): DecorationSet {
  const decos: Decoration[] = [];

  doc.descendants((node: any, pos: number) => {
    if (node.type === schema.nodes.heading) {
      decos.push(Decoration.widget(pos + 1, tokenWidget("#".repeat(node.attrs.level) + " "), { side: -1 }));
      return true;
    }

    if (node.type === schema.nodes.blockquote) {
      if (node.firstChild?.type === schema.nodes.paragraph) {
        decos.push(Decoration.widget(pos + 2, tokenWidget("> "), { side: -1 }));
      }
      return true;
    }

    if (node.type === schema.nodes.bullet_list) {
      node.forEach((item: any, offset: number) => {
        if (item.firstChild?.type === schema.nodes.paragraph) {
          decos.push(Decoration.widget(pos + offset + 3, tokenWidget("- "), { side: -1 }));
        }
      });
      return true;
    }

    if (node.type === schema.nodes.ordered_list) {
      let n = node.attrs.order ?? 1;
      node.forEach((item: any, offset: number) => {
        if (item.firstChild?.type === schema.nodes.paragraph) {
          decos.push(Decoration.widget(pos + offset + 3, tokenWidget(`${n}. `), { side: -1 }));
        }
        n += 1;
      });
      return true;
    }

    return true;
  });

  return DecorationSet.create(doc, decos);
}
