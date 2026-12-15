import { useMemo, type ReactNode } from "react";
import { AlertTriangle, Info, Lightbulb, MessageSquareWarning, OctagonAlert } from "lucide-react";
import { useI18n } from "../../i18n";
import { parseReleaseMarkdown, type ReleaseAlertKind, type ReleaseBlock, type ReleaseInline } from "../../releaseMarkdown";
import { Alert } from "../ui/Feedback";
import "./ReleaseNotes.css";

const ALERTS = {
  note: { variant: "info", icon: <Info />, title: "releaseAlertNote" },
  tip: { variant: "success", icon: <Lightbulb />, title: "releaseAlertTip" },
  important: { variant: "danger", icon: <MessageSquareWarning />, title: "releaseAlertImportant" },
  warning: { variant: "warning", icon: <AlertTriangle />, title: "releaseAlertWarning" },
  caution: { variant: "danger", icon: <OctagonAlert />, title: "releaseAlertCaution" },
} as const satisfies Record<ReleaseAlertKind, { variant: "info" | "success" | "warning" | "danger"; icon: ReactNode; title: string }>;

function Inline({ nodes }: { nodes: ReleaseInline[] }) {
  return <>{nodes.map((node, index) => {
    switch (node.type) {
      case "text": return node.text;
      case "break": return <br key={index} />;
      case "code": return <code key={index}>{node.text}</code>;
      case "strong": return <strong key={index}><Inline nodes={node.children} /></strong>;
      case "emphasis": return <em key={index}><Inline nodes={node.children} /></em>;
      case "strike": return <del key={index}><Inline nodes={node.children} /></del>;
      case "link": return <a key={index} href={node.href} target="_blank" rel="noreferrer"><Inline nodes={node.children} /></a>;
    }
  })}</>;
}

function Blocks({ blocks }: { blocks: ReleaseBlock[] }) {
  const { t } = useI18n();
  return <>{blocks.map((block, index) => {
    switch (block.type) {
      // The release card already carries the title, so body headings start one level below it.
      case "heading": return block.level <= 2
        ? <h4 key={index}><Inline nodes={block.children} /></h4>
        : <h5 key={index}><Inline nodes={block.children} /></h5>;
      case "paragraph": return <p key={index}><Inline nodes={block.children} /></p>;
      case "list": {
        const items = block.items.map((item, itemIndex) => {
          // A single-paragraph item reads as a plain bullet, without paragraph spacing.
          const only = item.blocks.length === 1 ? item.blocks[0] : null;
          const content = only?.type === "paragraph" ? <Inline nodes={only.children} /> : <Blocks blocks={item.blocks} />;
          return item.checked === undefined
            ? <li key={itemIndex}>{content}</li>
            : <li key={itemIndex} className="release-notes__task"><input type="checkbox" checked={item.checked} readOnly disabled />{content}</li>;
        });
        return block.ordered ? <ol key={index} start={block.start}>{items}</ol> : <ul key={index}>{items}</ul>;
      }
      case "alert": {
        const alert = ALERTS[block.kind];
        return <Alert key={index} className="release-notes__alert" variant={alert.variant} icon={alert.icon} title={t(alert.title)}>
          <Blocks blocks={block.blocks} />
        </Alert>;
      }
      case "quote": return <blockquote key={index}><Blocks blocks={block.blocks} /></blockquote>;
      case "code": return <pre key={index}><code>{block.text}</code></pre>;
      case "table": return <div key={index} className="release-notes__table"><table>
        <thead><tr>{block.head.map((cell, column) => <th key={column}><Inline nodes={cell} /></th>)}</tr></thead>
        <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, column) => <td key={column}><Inline nodes={cell} /></td>)}</tr>)}</tbody>
      </table></div>;
      case "rule": return <hr key={index} />;
    }
  })}</>;
}

/** Release notes written in GitHub-flavoured Markdown, rendered with the app's own components. */
export function ReleaseNotes({ markdown }: { markdown: string }) {
  const blocks = useMemo(() => parseReleaseMarkdown(markdown), [markdown]);
  if (blocks.length === 0) return null;
  return <div className="release-notes"><Blocks blocks={blocks} /></div>;
}
