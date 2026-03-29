import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import CopyButton from '@/components/shared/CopyButton';
import LazyImage from '@/components/shared/LazyImage';
import CodeBlock from '@/features/chat/components/CodeBlock';
import MessageMetadataTooltip from '@/features/chat/components/MessageMetadataTooltip';
import SessionIdentityCard from '@/features/chat/components/SessionIdentityCard';
import { extractSessionIdentities } from '@/utils/sessionIdentityParser';

import type { ProjectViewModel } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Components } from 'react-markdown';

/** Image data for display */
interface ImageData {
  data: string;
  name: string;
}

/** Image path reference */
interface ImagePath {
  path: string;
  name: string;
}

/** Base64 image from content blocks */
interface Base64Image {
  mediaType: string;
  data: string;
}

/** Extended message type with UI-specific properties */
type UserMessageType = {
  id?: string | number;
  content: string | unknown;
  timestamp?: string;
  isSkillContent?: boolean;
  skillName?: string;
  isFromAIMaster?: boolean;
  images?: ImageData[];
  imagePaths?: ImagePath[];
  base64Images?: Base64Image[];
} & UnknownRecord;

/** Project type */
type ProjectType = Pick<ProjectViewModel, 'name'>;

/** Preview image callback argument */
export interface PreviewImageArg {
  src: string;
  alt: string;
}

interface UserMessageProps {
  isGrouped?: boolean;
  message?: UserMessageType;
  onPreviewImage?: (img?: PreviewImageArg) => void;
  selectedProject?: ProjectType | null;
}

/** Markdown component config for white text on colored bubble backgrounds */
const userMarkdownComponents: Components = {
  h1: ({ children }) => <h1 className="text-lg font-bold mb-1">{children}</h1>,
  h2: ({ children }) => <h2 className="text-base font-bold mb-1">{children}</h2>,
  h3: ({ children }) => <h3 className="text-sm font-bold mb-1">{children}</h3>,
  h4: ({ children }) => <h4 className="text-sm font-semibold mb-1">{children}</h4>,
  h5: ({ children }) => <h5 className="text-sm font-semibold mb-1">{children}</h5>,
  h6: ({ children }) => <h6 className="text-sm font-medium mb-1">{children}</h6>,
  code: CodeBlock as Components['code'],
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-white/50 pl-3 my-2 opacity-90">{children}</blockquote>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      className="underline underline-offset-2 opacity-90 hover:opacity-100"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  p: ({ children }) => <div className="mb-1 last:mb-0">{children}</div>,
  ul: ({ children }) => <ul className="list-disc list-inside mb-1 space-y-0.5">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal list-inside mb-1 space-y-0.5">{children}</ol>,
  table: ({ children }) => (
    <div className="overflow-x-auto my-2">
      <table className="border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-white/30">{children}</thead>,
  th: ({ children }) => (
    <th className="px-2 py-1 text-left font-semibold border border-white/20">{children}</th>
  ),
  td: ({ children }) => <td className="px-2 py-1 border border-white/20">{children}</td>,
};

/**
 * Code component for bubble mode.
 * Inline code uses translucent white background to blend with the colored bubble.
 * Block code delegates to the standard CodeBlock (dark background works fine).
 */
const BubbleCode: Components['code'] = ({ node, className, children, ...props }) => {
  const raw = Array.isArray(children) ? children.join('') : String(children ?? '');
  const looksMultiline = /[\r\n]/.test(raw);
  const isInlineNode =
    typeof node === 'object' &&
    node !== null &&
    'type' in node &&
    (node as { type: string }).type === 'inlineCode';
  const shouldInline = isInlineNode || !looksMultiline;

  if (shouldInline) {
    return (
      <code
        className={`font-mono text-[0.9em] px-1.5 py-0.5 rounded-md bg-white/20 border border-white/20 whitespace-pre-wrap break-words ${className || ''}`}
        {...props}
      >
        {children}
      </code>
    );
  }

  // Block code: delegate to CodeBlock (its dark bg works well in bubbles)
  return (
    <CodeBlock node={node} className={className} {...props}>
      {children}
    </CodeBlock>
  );
};

/** Markdown components for bubble mode (white text on colored background) */
const bubbleMarkdownComponents: Components = {
  code: BubbleCode,
  h1: ({ children }) => <h1 className="text-lg font-bold mb-1">{children}</h1>,
  h2: ({ children }) => <h2 className="text-base font-bold mb-1">{children}</h2>,
  h3: ({ children }) => <h3 className="text-sm font-bold mb-1">{children}</h3>,
  h4: ({ children }) => <h4 className="text-sm font-semibold mb-1">{children}</h4>,
  h5: ({ children }) => <h5 className="text-sm font-semibold mb-1">{children}</h5>,
  h6: ({ children }) => <h6 className="text-sm font-medium mb-1">{children}</h6>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-white/50 pl-3 my-2 opacity-90">{children}</blockquote>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      className="underline underline-offset-2 opacity-90 hover:opacity-100"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  p: ({ children }) => <div className="mb-1 last:mb-0">{children}</div>,
  ul: ({ children }) => <ul className="list-disc list-inside mb-1 space-y-0.5">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal list-inside mb-1 space-y-0.5">{children}</ol>,
  table: ({ children }) => (
    <div className="overflow-x-auto my-2">
      <table className="border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-white/30">{children}</thead>,
  th: ({ children }) => (
    <th className="px-2 py-1 text-left font-semibold border border-white/20">{children}</th>
  ),
  td: ({ children }) => <td className="px-2 py-1 border border-white/20">{children}</td>,
};

/**
 * UserMessage component - Displays user messages with images
 * @component
 */
const UserMessage: React.FC<UserMessageProps> = ({
  message,
  isGrouped,
  selectedProject,
  onPreviewImage,
}: UserMessageProps) => {
  if (!message) {
    return null;
  }

  if (message.isSkillContent) {
    return (
      <div className="w-full px-3 sm:px-0">
        <details className="group my-2">
          <summary className="list-none cursor-pointer bg-purple-50/50 dark:bg-purple-900/20 border-l-2 border-purple-400 dark:border-purple-500 pl-3 py-2 hover:bg-purple-100/50 dark:hover:bg-purple-800/30 transition-colors rounded-r">
            <div className="flex items-center gap-2">
              <svg
                className="w-4 h-4 text-purple-600 dark:text-purple-400 transition-transform group-open:rotate-90"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
              <span className="text-sm font-medium text-purple-700 dark:text-purple-300">
                Skill: {message.skillName || 'Unknown'}
              </span>
              <span className="text-xs text-purple-500 dark:text-purple-400">
                (Skill documentation injected into conversation)
              </span>
            </div>
          </summary>
          <div className="mt-2 pl-3 border-l-2 border-purple-200 dark:border-purple-700">
            <pre className="text-xs text-gray-600 dark:text-gray-400 whitespace-pre-wrap overflow-x-auto max-h-64 overflow-y-auto bg-gray-50 dark:bg-gray-800/50 p-2 rounded">
              {String(message.content ?? '')}
            </pre>
          </div>
        </details>
      </div>
    );
  }

  const rawContentStr = String(message.content ?? '');
  const { cleanText: contentStr, identities } = extractSessionIdentities(rawContentStr);
  const isAIMaster = Boolean(message.isFromAIMaster);

  return (
    <div className="flex items-end space-x-0 sm:space-x-3 w-full sm:w-auto sm:max-w-[85%] md:max-w-md lg:max-w-lg xl:max-w-xl group">
      <div
        className={`${isAIMaster ? 'bg-purple-600' : 'bg-blue-600'} text-white rounded-2xl rounded-br-md px-3 sm:px-4 py-2 shadow-sm flex-1 sm:flex-initial`}
      >
        <div className="text-sm break-words">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={bubbleMarkdownComponents}>
            {contentStr}
          </ReactMarkdown>
          {identities.length > 0 && (
            <div className="mt-1.5">
              {identities.map((identity, idx) => (
                <SessionIdentityCard key={idx} identity={identity} variant="bubble" />
              ))}
            </div>
          )}
        </div>

        {/* Display base64 images (from current session) */}
        {message.images && message.images.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {message.images.map((img, idx) => (
              <img
                key={idx}
                src={img.data}
                alt={img.name}
                className="rounded-lg max-w-full h-auto cursor-pointer hover:opacity-90 transition-opacity"
                onClick={() => onPreviewImage && onPreviewImage({ src: img.data, alt: img.name })}
              />
            ))}
          </div>
        )}

        {/* Display images from file paths (loaded from session history) */}
        {message.imagePaths && message.imagePaths.length > 0 && selectedProject && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {message.imagePaths.map((img, idx) => (
              <LazyImage
                key={idx}
                imagePath={img.path}
                projectName={selectedProject.name}
                alt={img.name}
                onPreviewImage={onPreviewImage}
              />
            ))}
          </div>
        )}

        {/* Display base64 images (from jsonl content blocks) */}
        {message.base64Images && message.base64Images.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {message.base64Images.map((img, idx) => (
              <img
                key={idx}
                src={`data:${img.mediaType};base64,${img.data}`}
                alt={`Image ${idx + 1}`}
                className="max-w-full rounded-lg border border-gray-700 cursor-pointer hover:opacity-90 transition-opacity"
                style={{ maxHeight: '300px', objectFit: 'contain' }}
                onClick={() =>
                  onPreviewImage &&
                  onPreviewImage({
                    src: `data:${img.mediaType};base64,${img.data}`,
                    alt: `Image ${idx + 1}`,
                  })
                }
              />
            ))}
          </div>
        )}

        <div
          className={`flex items-center justify-end gap-2 text-xs ${isAIMaster ? 'text-purple-100' : 'text-blue-100'} mt-1`}
        >
          <MessageMetadataTooltip message={message}>
            <span>{message.timestamp ? new Date(message.timestamp).toLocaleTimeString() : ''}</span>
          </MessageMetadataTooltip>
          {Boolean(message.content) && (
            <CopyButton
              text={rawContentStr}
              variant="user"
              className="opacity-0 group-hover:opacity-100 transition-opacity"
            />
          )}
        </div>
      </div>

      {!isGrouped && (
        <div
          className={`hidden sm:flex w-8 h-8 ${isAIMaster ? 'bg-purple-600' : 'bg-blue-600'} rounded-full items-center justify-center text-white text-sm flex-shrink-0`}
          title={isAIMaster ? 'Message from AI Master' : 'User message'}
        >
          {isAIMaster ? 'M' : 'U'}
        </div>
      )}
    </div>
  );
};

export default UserMessage;
