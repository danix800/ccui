import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';

import CopyButton from '@/components/shared/CopyButton';
import LazyImage from '@/components/shared/LazyImage';
import CodeBlock from '@/features/chat/components/CodeBlock';
import Markdown from '@/features/chat/components/Markdown';
import MessageMetadataTooltip from '@/features/chat/components/MessageMetadataTooltip';
import { useBubbleResize } from '@/hooks/useBubbleResize';
import { authenticatedFetch } from '@/utils/api';
import { formatMessageTimestamp } from '@/utils/dateUtils';
import { createLogger } from '@/utils/logger';
import { stripCcuiMetadata } from '@/utils/messageConverter';
import { extractSessionIdentities } from '@/utils/sessionIdentityParser';
import { pathToProjectName } from '@shared/utils/project-name';

import type { SenderType } from '@/utils/messageConverter';
import type { SessionIdentity } from '@/utils/sessionIdentityParser';
import type { ProjectViewModel } from '@shared/models';
import type { UnknownRecord } from '@shared/models/core/common';
import type { Components } from 'react-markdown';

const log = createLogger('UserMessage');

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
  /** @deprecated Use senderType instead */
  isFromAIMaster?: boolean;
  senderType?: SenderType;
  images?: ImageData[];
  imagePaths?: ImagePath[];
  base64Images?: Base64Image[];
  /** Attached video for playback in chat bubble */
  video?: {
    url: string;
    name: string;
    duration?: number;
    transcription?: string | null;
    /** Persistent server path for lazy loading after refresh */
    videoPath?: string;
    /** Extracted frames sent to the LLM (base64 data) for user inspection */
    frames?: Array<{ data: string; name: string }>;
  };
} & UnknownRecord;

/** Project type */
type ProjectType = Pick<ProjectViewModel, 'name' | 'path'>;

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
  /**
   * Forwarded to `<Markdown>` so that `*[title](path::app-id)` references in
   * a sent message bubble render as a clickable `SessionRefBadge`. Optional;
   * when absent the badge still renders but clicking it is a no-op.
   */
  onNavigateToSession?: (projectPath: string, appSessionId: string) => void;
}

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
  // Wrap with data-bubble-code to override contain:inline-size via CSS,
  // breaking the circular sizing dependency with the flex-initial bubble.
  return (
    <div data-bubble-code className="overflow-x-auto">
      <CodeBlock node={node} className={className} {...props}>
        {children}
      </CodeBlock>
    </div>
  );
};

/** Markdown components for bubble mode (white text on colored background) */
const bubbleMarkdownComponents: Components = {
  code: BubbleCode,
  // Strip the outer <pre> that ReactMarkdown wraps around fenced code blocks.
  // CodeBlock already renders its own <pre> via SyntaxHighlighter, so the extra
  // wrapper only causes nested-pre issues and prevents contain:inline-size from working.
  pre: ({ children }) => <>{children}</>,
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
  li: ({ children }) => <li className="[&>div:first-child]:inline">{children}</li>,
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

/** Extract project name from a project path */
function projectNameFromPath(projectPath: string): string {
  const parts = projectPath.replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] || 'unknown';
}

/** External link icon - for parent identity (outgoing link to parent) */
const ExternalLinkIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14">
    <path d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5z" />
    <path d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0v-5z" />
  </svg>
);

/** Reply/return icon - for child/master identity (incoming message from child) */
const ReplyIcon: React.FC = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14">
    <path d="M6.598 5.5a.5.5 0 0 0-.354-.854H2.707l3.147-3.146a.5.5 0 1 0-.708-.708l-4 4a.5.5 0 0 0 0 .708l4 4a.5.5 0 0 0 .708-.708L2.707 5.646h3.537a.5.5 0 0 0 .354-.146zM7 5.5a4.5 4.5 0 0 1 4.5 4.5v3.5a.5.5 0 0 1-1 0V10A3.5 3.5 0 0 0 7 6.5H6.5a.5.5 0 0 1 0-1H7z" />
  </svg>
);

/** Pick the right icon based on identity types */
function identityIcon(identities: SessionIdentity[]): React.ReactNode {
  const hasIncoming = identities.some((id) => id.type === 'child' || id.type === 'master');
  if (hasIncoming) return <ReplyIcon />;
  return <ExternalLinkIcon />;
}

/** Identity popover shown on hover of the link icon */
const IdentityPopover: React.FC<{
  identities: SessionIdentity[];
  visible: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}> = ({ identities, visible, anchorRef, onMouseEnter, onMouseLeave }) => {
  const [position, setPosition] = useState<{ bottom: number; right: number } | null>(null);

  useEffect(() => {
    if (visible && anchorRef.current) {
      const rect = anchorRef.current.getBoundingClientRect();
      setPosition({
        bottom: window.innerHeight - rect.top + 4,
        right: window.innerWidth - rect.right,
      });
    }
  }, [visible, anchorRef]);

  if (!visible || !position) return null;

  return (
    <div
      className="fixed z-50 min-w-[240px] max-w-[360px] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg p-3 text-xs"
      style={{ bottom: position.bottom, right: position.right }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {identities.map((identity, idx) => {
        const projName = projectNameFromPath(identity.projectPath);
        const labelMap = { parent: 'Parent Session', child: 'Child Session', master: 'AI Master' };
        const colorMap = {
          parent: 'text-blue-600 dark:text-blue-400',
          child: 'text-emerald-600 dark:text-emerald-400',
          master: 'text-purple-600 dark:text-purple-400',
        };
        return (
          <div
            key={idx}
            className={idx > 0 ? 'mt-2 pt-2 border-t border-gray-200 dark:border-gray-700' : ''}
          >
            <div className={`font-semibold mb-1 ${colorMap[identity.type]}`}>
              {labelMap[identity.type]}
            </div>
            <div className="flex flex-col gap-0.5 text-gray-600 dark:text-gray-400">
              <div>
                <span className="text-gray-400 dark:text-gray-500">Project: </span>
                <span className="font-mono">{projName}</span>
              </div>
              <div>
                <span className="text-gray-400 dark:text-gray-500">Session: </span>
                {identity.sessionId !== 'unknown' ? (
                  <Link
                    to={`/session/${identity.sessionId}`}
                    className={`font-mono ${colorMap[identity.type]} hover:underline`}
                  >
                    {identity.sessionId}
                  </Link>
                ) : (
                  <span className="font-mono">{identity.sessionId}</span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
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
  onNavigateToSession,
}: UserMessageProps) => {
  const { customWidth, isResizing, handleMouseDown, resetWidth } = useBubbleResize();
  const { t } = useTranslation();
  const yesterdayLabel = t('common:time.yesterday');
  // Hooks must be called unconditionally, before any early returns
  const [showIdentityPopover, setShowIdentityPopover] = useState(false);
  const linkIconRef = useRef<HTMLButtonElement>(null);
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Lazy-load video from videoPath when url is empty (e.g., after page refresh)
  const [lazyVideoUrl, setLazyVideoUrl] = useState<string | null>(null);
  const videoObjectUrlRef = useRef<string | null>(null);
  const videoLoadingRef = useRef(false);
  const [showFrames, setShowFrames] = useState(false);
  const loadVideoFromPath = useCallback(async (videoPath: string, projectName: string) => {
    if (videoLoadingRef.current) return;
    videoLoadingRef.current = true;
    try {
      const response = await authenticatedFetch(
        `/api/projects/${pathToProjectName(projectName)}/files/content?path=${encodeURIComponent(videoPath)}`
      );
      if (!response.ok) throw new Error('Failed to load video');
      const blob = await response.blob();
      if (videoObjectUrlRef.current) {
        URL.revokeObjectURL(videoObjectUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      videoObjectUrlRef.current = url;
      setLazyVideoUrl(url);
    } catch (err) {
      log.error('failed to load video from path', { videoPath, err });
      videoLoadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (message?.video?.videoPath && !message.video.url && selectedProject?.name && !lazyVideoUrl) {
      void loadVideoFromPath(message.video.videoPath, selectedProject.path);
    }
  }, [
    message?.video?.videoPath,
    message?.video?.url,
    selectedProject?.name,
    selectedProject?.path,
    lazyVideoUrl,
    loadVideoFromPath,
  ]);

  // Cleanup blob URL on unmount only (not on dependency changes)
  useEffect(() => {
    return () => {
      if (videoObjectUrlRef.current) {
        URL.revokeObjectURL(videoObjectUrlRef.current);
        videoObjectUrlRef.current = null;
      }
    };
  }, []);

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
            <div className="max-h-96 overflow-y-auto bg-gray-50 dark:bg-gray-800/50 p-3 rounded">
              <div
                className="prose prose-xs prose-purple dark:prose-invert max-w-none
                prose-headings:text-purple-800 dark:prose-headings:text-purple-300
                prose-headings:text-sm prose-headings:font-semibold prose-headings:mt-3 prose-headings:mb-1
                prose-p:text-xs prose-p:text-gray-600 dark:prose-p:text-gray-400 prose-p:my-1
                prose-li:text-xs prose-li:text-gray-600 dark:prose-li:text-gray-400
                prose-code:text-xs prose-code:text-purple-700 dark:prose-code:text-purple-300
                prose-pre:text-xs prose-pre:bg-gray-100 dark:prose-pre:bg-gray-900/50 prose-pre:my-1
                prose-table:text-xs
                prose-a:text-purple-600 dark:prose-a:text-purple-400
                prose-strong:text-gray-700 dark:prose-strong:text-gray-300
                [&_hr]:my-2"
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {String(message.content ?? '')}
                </ReactMarkdown>
              </div>
            </div>
          </div>
        </details>
      </div>
    );
  }

  const rawContentStr = String(message.content ?? '');
  const { cleanText: contentStr, identities } = extractSessionIdentities(rawContentStr);

  const senderType: SenderType = message.senderType ?? (message.isFromAIMaster ? 'master' : 'user');

  // For session type, derive avatar letter and tooltip from identity info.
  // Priority: child/master identity (from send_msg) → parent identity (from create_session).
  // In create_session, the sender IS the parent, so use its info for the avatar.
  const senderIdentity =
    identities.find((id) => id.type === 'child' || id.type === 'master') ||
    identities.find((id) => id.type === 'parent') ||
    null;
  const senderProjectName = senderIdentity ? projectNameFromPath(senderIdentity.projectPath) : null;

  const SENDER_STYLES: Record<
    SenderType,
    { bg: string; text: string; avatar: string; title: string }
  > = {
    user: { bg: 'bg-blue-600', text: 'text-blue-100', avatar: 'U', title: 'User message' },
    master: {
      bg: 'bg-purple-600',
      text: 'text-purple-100',
      avatar: 'M',
      title: 'Message from AI Master',
    },
    session: {
      bg: 'bg-teal-600',
      text: 'text-teal-100',
      avatar: senderProjectName ? senderProjectName[0].toUpperCase() : 'S',
      title: senderIdentity
        ? `Message from ${senderProjectName}:${senderIdentity.sessionId}`
        : 'Message from another session',
    },
  };
  const style = SENDER_STYLES[senderType];

  return (
    <div
      className="flex items-end space-x-0 sm:space-x-3 w-full sm:w-auto sm:max-w-[85%] md:max-w-md lg:max-w-lg xl:max-w-xl group"
      data-bubble-resizable
      style={customWidth ? { maxWidth: `${customWidth}px` } : undefined}
    >
      {/* Drag handle on the left edge */}
      <div
        className={`hidden sm:flex items-center self-stretch cursor-col-resize select-none opacity-0 group-hover:opacity-100 transition-opacity ${isResizing ? '!opacity-100' : ''}`}
        onMouseDown={handleMouseDown}
        onDoubleClick={resetWidth}
        title="Drag to resize / Double-click to reset"
      >
        <div className="w-1 h-8 rounded-full bg-gray-400 dark:bg-gray-500 hover:bg-blue-400 dark:hover:bg-blue-400 transition-colors" />
      </div>

      <div
        className={`${style.bg} text-white rounded-2xl rounded-br-md px-3 sm:px-4 py-2 shadow-sm flex-1 sm:flex-initial min-w-0`}
      >
        <div className="text-sm break-words">
          <Markdown components={bubbleMarkdownComponents} onNavigateToSession={onNavigateToSession}>
            {contentStr}
          </Markdown>
        </div>

        {/* Display attached video */}
        {message.video && (message.video.url || lazyVideoUrl) && (
          <div className="mt-2">
            <video
              src={message.video.url || lazyVideoUrl || undefined}
              controls
              className="rounded-lg max-w-full"
              style={{ maxHeight: '300px' }}
              preload="metadata"
            >
              Your browser does not support the video tag.
            </video>
            {message.video.transcription && (
              <div className="mt-1 text-xs opacity-80 bg-white/10 rounded px-2 py-1">
                <span className="font-medium">Transcription: </span>
                {message.video.transcription}
              </div>
            )}
          </div>
        )}
        {/* Video loading state when videoPath exists but not yet loaded */}
        {message.video && !message.video.url && !lazyVideoUrl && message.video.videoPath && (
          <div className="mt-2 flex items-center gap-2 text-xs opacity-60">
            <div className="w-4 h-4 border-2 border-white/30 border-t-white/80 rounded-full animate-spin" />
            <span>Loading video...</span>
          </div>
        )}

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
        {/* Skip frame images when a video is present (frames are for the LLM, video player is for the user) */}
        {message.imagePaths &&
          message.imagePaths.length > 0 &&
          selectedProject &&
          !message.video?.videoPath && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              {message.imagePaths.map((img, idx) => (
                <LazyImage
                  key={idx}
                  imagePath={img.path}
                  projectName={selectedProject.path}
                  alt={img.name}
                  onPreviewImage={onPreviewImage}
                />
              ))}
            </div>
          )}

        {/* Display base64 images (from jsonl content blocks) */}
        {/* Skip when video is present - those are extracted frames for the LLM */}
        {message.base64Images && message.base64Images.length > 0 && !message.video?.videoPath && (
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

        {/* Expandable video frames grid (toggled by the frames button below) */}
        {showFrames && message.video && (
          <div className="mt-2">
            <div className="text-xs opacity-70 mb-1">
              Frames sent to LLM (
              {message.video.frames?.length ||
                message.imagePaths?.length ||
                message.base64Images?.length ||
                0}
              )
            </div>
            <div className="grid grid-cols-4 gap-1">
              {/* Live session: base64 frames from video.frames */}
              {message.video.frames?.map((frame, idx) => (
                <img
                  key={`frame-${idx}`}
                  src={
                    frame.data.startsWith('data:')
                      ? frame.data
                      : `data:image/jpeg;base64,${frame.data}`
                  }
                  alt={frame.name}
                  className="rounded w-full h-auto cursor-pointer hover:opacity-80 transition-opacity border border-white/20"
                  onClick={() =>
                    onPreviewImage &&
                    onPreviewImage({
                      src: frame.data.startsWith('data:')
                        ? frame.data
                        : `data:image/jpeg;base64,${frame.data}`,
                      alt: frame.name,
                    })
                  }
                />
              ))}
              {/* After refresh: image paths from JSONL (only when no base64 frames) */}
              {!message.video.frames &&
                message.imagePaths &&
                selectedProject &&
                message.imagePaths.map((img, idx) => (
                  <LazyImage
                    key={`path-frame-${idx}`}
                    imagePath={img.path}
                    projectName={selectedProject.name}
                    alt={img.name}
                    onPreviewImage={onPreviewImage}
                  />
                ))}
              {/* After refresh fallback: base64 images from JSONL content blocks */}
              {!message.video.frames &&
                !message.imagePaths?.length &&
                message.base64Images?.map((img, idx) => (
                  <img
                    key={`b64-frame-${idx}`}
                    src={`data:${img.mediaType};base64,${img.data}`}
                    alt={`Frame ${idx + 1}`}
                    className="rounded w-full h-auto cursor-pointer hover:opacity-80 transition-opacity border border-white/20"
                    onClick={() =>
                      onPreviewImage &&
                      onPreviewImage({
                        src: `data:${img.mediaType};base64,${img.data}`,
                        alt: `Frame ${idx + 1}`,
                      })
                    }
                  />
                ))}
            </div>
          </div>
        )}

        <div className={`flex items-center justify-end gap-2 text-xs ${style.text} mt-1`}>
          <MessageMetadataTooltip message={message}>
            <span>
              {message.timestamp ? formatMessageTimestamp(message.timestamp, yesterdayLabel) : ''}
            </span>
          </MessageMetadataTooltip>
          {/* Frames toggle button — show when video has frames, imagePaths, or base64Images (after refresh) */}
          {message.video &&
            (message.video.frames?.length ||
              (message.video.videoPath &&
                (message.imagePaths?.length || message.base64Images?.length))) && (
              <button
                type="button"
                className={`transition-opacity cursor-pointer ${showFrames ? 'opacity-100' : 'opacity-60 hover:opacity-100'}`}
                onClick={() => setShowFrames((v) => !v)}
                title={showFrames ? 'Hide extracted frames' : 'Show frames sent to LLM'}
              >
                <svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14">
                  <path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h3A1.5 1.5 0 0 1 7 2.5v3A1.5 1.5 0 0 1 5.5 7h-3A1.5 1.5 0 0 1 1 5.5v-3zm8 0A1.5 1.5 0 0 1 10.5 1h3A1.5 1.5 0 0 1 15 2.5v3A1.5 1.5 0 0 1 13.5 7h-3A1.5 1.5 0 0 1 9 5.5v-3zm-8 8A1.5 1.5 0 0 1 2.5 9h3A1.5 1.5 0 0 1 7 10.5v3A1.5 1.5 0 0 1 5.5 15h-3A1.5 1.5 0 0 1 1 13.5v-3zm8 0A1.5 1.5 0 0 1 10.5 9h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 13.5v-3z" />
                </svg>
              </button>
            )}
          {identities.length > 0 && (
            <button
              ref={linkIconRef}
              type="button"
              className="opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
              onMouseEnter={() => {
                if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
                setShowIdentityPopover(true);
              }}
              onMouseLeave={() => {
                hideTimeoutRef.current = setTimeout(() => setShowIdentityPopover(false), 150);
              }}
            >
              {identityIcon(identities)}
            </button>
          )}
          {Boolean(message.content) && (
            <CopyButton
              text={stripCcuiMetadata(contentStr)}
              variant="user"
              className="opacity-0 group-hover:opacity-100 transition-opacity"
            />
          )}
        </div>
        {identities.length > 0 && (
          <IdentityPopover
            identities={identities}
            visible={showIdentityPopover}
            anchorRef={linkIconRef}
            onMouseEnter={() => {
              if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
              setShowIdentityPopover(true);
            }}
            onMouseLeave={() => {
              hideTimeoutRef.current = setTimeout(() => setShowIdentityPopover(false), 150);
            }}
          />
        )}
      </div>

      {!isGrouped && (
        <div
          className={`hidden sm:flex w-8 h-8 ${style.bg} rounded-full items-center justify-center text-white text-sm flex-shrink-0`}
          title={style.title}
        >
          {style.avatar}
        </div>
      )}
    </div>
  );
};

export default UserMessage;
