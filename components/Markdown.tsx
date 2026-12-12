import React from "react";

function inline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    if (match[1]) nodes.push(<strong key={`${keyPrefix}-b-${i}`}>{match[1]}</strong>);
    if (match[2]) nodes.push(<code key={`${keyPrefix}-c-${i}`}>{match[2]}</code>);
    last = match.index + match[0].length;
    i += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

type Block = { type: "h" | "p" | "li"; text: string };

export default function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      blocks.push({ type: "p", text: "" });
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      blocks.push({ type: "h", text: heading[1] });
      continue;
    }
    const bullet = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      blocks.push({ type: "li", text: bullet[1] });
      continue;
    }
    blocks.push({ type: "p", text: line });
  }

  const out: React.ReactNode[] = [];
  let list: string[] = [];
  let key = 0;

  const flush = () => {
    if (list.length === 0) return;
    out.push(
      <ul key={`ul-${key++}`}>
        {list.map((item, idx) => (
          <li key={idx}>{inline(item, `li-${key}-${idx}`)}</li>
        ))}
      </ul>,
    );
    list = [];
  };

  for (const block of blocks) {
    if (block.type === "li") {
      list.push(block.text);
      continue;
    }
    flush();
    if (block.type === "h") {
      out.push(<h3 key={`h-${key++}`}>{inline(block.text, `h-${key}`)}</h3>);
    } else if (block.text.trim()) {
      out.push(<p key={`p-${key++}`}>{inline(block.text, `p-${key}`)}</p>);
    }
  }
  flush();

  return <div className="md">{out}</div>;
}
