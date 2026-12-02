"use client";

import { Children, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";

const EVAL_TONES: Record<
  "🔴" | "🟡" | "🟢",
  { label: string; className: string }
> = {
  "🔴": {
    label: "未掌握",
    className: "bg-rose-100 text-rose-700 ring-rose-200",
  },
  "🟡": {
    label: "半掌握",
    className: "bg-amber-100 text-amber-700 ring-amber-200",
  },
  "🟢": {
    label: "已掌握",
    className: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  },
};

function EvalBadge({ status }: { status: "🔴" | "🟡" | "🟢" }) {
  const tone = EVAL_TONES[status];
  return (
    <span
      className={`mx-1 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold ring-1 ${tone.className}`}
    >
      {status} {tone.label}
    </span>
  );
}

function renderInline(text: string): ReactNode[] {
  const regex =
    /\[评估:\s*(🔴|🟡|🟢)[^\]]*\]|\[通关:\s*(?:true|false)\]/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      nodes.push(text.slice(lastIndex, index));
    }

    const status = match[1];
    if (status === "🔴" || status === "🟡" || status === "🟢") {
      nodes.push(<EvalBadge key={`${index}-${status}`} status={status} />);
    }
    // [通关: true] 只用于状态解析，不在对话正文中展示

    lastIndex = index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) =>
    typeof child === "string" ? renderInline(child) : child,
  );
}

/** 流式过程中隐藏尚未接收完整的 [评估: ...] 标记 */
function stripPartialMarker(text: string): string {
  const lastOpen = text.lastIndexOf("[");
  if (lastOpen === -1) return text;
  const lastClose = text.lastIndexOf("]");
  return lastClose < lastOpen ? text.slice(0, lastOpen) : text;
}

export default function ChatMarkdown({
  text,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
}) {
  const content = streaming ? stripPartialMarker(text) : text;

  return (
    <div className="chat-markdown text-sm leading-7 text-slate-700">
      <ReactMarkdown
        components={{
          h1: ({ children }) => (
            <h1 className="mt-3 text-base font-semibold text-slate-900">
              {renderChildren(children)}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 text-[15px] font-semibold text-slate-900">
              {renderChildren(children)}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              {renderChildren(children)}
            </h3>
          ),
          p: ({ children }) => (
            <p className="mt-2 whitespace-pre-wrap break-words">
              {renderChildren(children)}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="mt-2 list-disc space-y-1 pl-5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mt-2 list-decimal space-y-1 pl-5">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="pl-0.5">{renderChildren(children)}</li>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-slate-900">
              {renderChildren(children)}
            </strong>
          ),
          em: ({ children }) => <em>{renderChildren(children)}</em>,
          blockquote: ({ children }) => (
            <blockquote className="mt-2 border-l-2 border-slate-300 pl-3 text-slate-500">
              {children}
            </blockquote>
          ),
          code: ({ children }) => (
            <code className="rounded bg-slate-100 px-1 py-0.5 text-[12px] text-slate-800">
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-100 p-3 text-[12px]">
              {children}
            </pre>
          ),
        }}
      >
        {content}
      </ReactMarkdown>

      {streaming && (
        <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-slate-400 align-middle" />
      )}
    </div>
  );
}
