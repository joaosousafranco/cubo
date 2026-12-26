import { createContext, useContext } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { TextLink } from './Links';

/** Whether the text being drawn is inside a link, where another link cannot be put. */
const InLink = createContext(false);

/** What an image in agent text may be: one the office serves (shown), a remote one (shown as its address), or neither. */
function imageSource(
  src: unknown,
): { readonly kind: 'office' | 'remote'; readonly url: string } | { readonly kind: 'none' } {
  if (typeof src !== 'string' || !src || !URL.canParse(src, window.location.href))
    return { kind: 'none' };
  const url = new URL(src, window.location.href);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { kind: 'none' };
  return { kind: url.origin === window.location.origin ? 'office' : 'remote', url: url.href };
}

/**
 * An image in agent text. Only one the office itself serves is fetched: any other address is shown as text (a link, unless
 * it is already inside one), so reading a reply never makes the browser load from the network.
 */
function MarkdownImage({ src, alt }: { src: unknown; alt: string | undefined }) {
  const inLink = useContext(InLink);
  const image = imageSource(src);
  if (image.kind === 'office') return <img src={image.url} alt={alt} className="max-w-full" />;
  if (image.kind === 'none') return <span>{alt}</span>;
  return (
    <span className="break-all">
      {alt ? `${alt} ` : null}
      {inLink ? image.url : <TextLink href={image.url}>{image.url}</TextLink>}
    </span>
  );
}

const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <InLink.Provider value>
      <TextLink href={href}>{children}</TextLink>
    </InLink.Provider>
  ),
  img: ({ node: _node, src, alt }) => <MarkdownImage src={src} alt={alt} />,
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

/** Agent text, as the Markdown it is written in. Raw HTML is never rendered, and an image is shown only if the office serves it. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
