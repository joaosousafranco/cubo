import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { TextLink } from './Links';

const COMPONENTS: Components = {
  a: ({ href, children }) => <TextLink href={href}>{children}</TextLink>,
  code: ({ node: _node, className, ...props }) => (
    <code
      {...props}
      className={className ?? 'rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]'}
    />
  ),
  pre: ({ node: _node, ...props }) => (
    <pre
      {...props}
      className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs [&_code]:bg-transparent [&_code]:p-0"
    />
  ),
  ul: ({ node: _node, ...props }) => <ul {...props} className="list-disc pl-5" />,
  ol: ({ node: _node, ...props }) => <ol {...props} className="list-decimal pl-5" />,
  table: ({ node: _node, ...props }) => (
    <table
      {...props}
      className="w-full border-collapse text-xs [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1"
    />
  ),
  h1: ({ node: _node, ...props }) => <h4 {...props} className="text-base font-semibold" />,
  h2: ({ node: _node, ...props }) => <h4 {...props} className="text-base font-semibold" />,
  h3: ({ node: _node, ...props }) => <h4 {...props} className="text-sm font-semibold" />,
};

/** Agent text, as the Markdown it is written in. Raw HTML is never rendered. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
