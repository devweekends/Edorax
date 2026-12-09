"use client";

import { Fragment, useMemo, type ReactNode } from "react";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

// A small reader for the Markdown the course builder writes (roadmaps, plans, chapters).
// Headings, paragraphs, lists, tables, quotes and code. Raw HTML is never rendered.

type MdNode = {
  type: string;
  value?: string;
  depth?: number;
  ordered?: boolean;
  url?: string;
  lang?: string | null;
  align?: (string | null)[];
  children?: MdNode[];
};

function kids(node: MdNode, inListItem = false): ReactNode {
  return node.children?.map((child, index) => <Node key={index} node={child} inListItem={inListItem} />);
}

function safeHref(url: string | undefined): string | undefined {
  return url && /^(https?:|mailto:|\/|#)/i.test(url) ? url : undefined;
}

function Node({ node, inListItem = false }: { node: MdNode; inListItem?: boolean }): ReactNode {
  switch (node.type) {
    case "root":
      return <>{kids(node)}</>;
    case "heading": {
      const depth = node.depth ?? 2;
      const cls = depth <= 1 ? "mt-5 mb-2 text-lg font-semibold" : depth === 2 ? "mt-5 mb-2 text-base font-semibold" : "mt-4 mb-1.5 text-sm font-semibold";
      return <p role="heading" aria-level={Math.min(depth + 2, 6)} className={`${cls} text-foreground first:mt-0`}>{kids(node)}</p>;
    }
    case "paragraph":
      return inListItem ? <>{kids(node)}</> : <p className="my-2 leading-7 first:mt-0 last:mb-0">{kids(node)}</p>;
    case "text":
      return <>{node.value}</>;
    case "strong":
      return <strong className="font-semibold text-foreground">{kids(node)}</strong>;
    case "emphasis":
      return <em>{kids(node)}</em>;
    case "delete":
      return <del>{kids(node)}</del>;
    case "inlineCode":
      return <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{node.value}</code>;
    case "code":
      return <pre className="my-3 overflow-x-auto rounded-lg border bg-muted/50 p-3 text-xs leading-relaxed"><code>{node.value}</code></pre>;
    case "break":
      return <br />;
    case "thematicBreak":
      return <hr className="my-4" />;
    case "blockquote":
      return <blockquote className="my-3 border-l-2 border-primary pl-3 text-muted-foreground">{kids(node)}</blockquote>;
    case "list": {
      const Tag = node.ordered ? "ol" : "ul";
      return <Tag className={`my-2 space-y-1 pl-5 ${node.ordered ? "list-decimal" : "list-disc"}`}>{kids(node)}</Tag>;
    }
    case "listItem":
      return <li className="leading-7 marker:text-muted-foreground">{kids(node, true)}</li>;
    case "link": {
      const href = safeHref(node.url);
      return href ? <a href={href} target="_blank" rel="noreferrer noopener" className="text-primary underline underline-offset-2">{kids(node)}</a> : <>{kids(node)}</>;
    }
    case "table":
      return <div className="my-3 overflow-x-auto"><table className="w-full border-collapse text-xs"><tbody>{kids(node)}</tbody></table></div>;
    case "tableRow":
      return <tr className="border-b">{kids(node)}</tr>;
    case "tableCell":
      return <td className="px-2 py-1.5 align-top">{kids(node)}</td>;
    default:
      // Raw HTML and anything unknown: show the plain text it holds, never markup.
      return node.children ? <Fragment>{kids(node)}</Fragment> : node.value ? <>{node.value}</> : null;
  }
}

export function ReadableMarkdown({ text }: { text: string }) {
  const tree = useMemo(() => unified().use(remarkParse).use(remarkGfm).parse(text) as unknown as MdNode, [text]);
  return <div className="text-sm text-foreground"><Node node={tree} /></div>;
}
