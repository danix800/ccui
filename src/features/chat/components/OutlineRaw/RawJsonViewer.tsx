import React, { useCallback, useState } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RawJsonViewerProps {
  data: Record<string, unknown>;
  onUuidClick?: (uuid: string) => void;
}

// Fields whose string values render as clickable UUID links
const UUID_FIELDS = new Set(['uuid', 'parentUuid', 'logicalParentUuid']);

// Max visible chars for long strings before truncation
const MAX_STRING_LEN = 500;

// Levels auto-expanded by default
const AUTO_EXPAND_DEPTH = 2;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Produce a stable key for collapsed state tracking */
function pathKey(path: ReadonlyArray<string | number>): string {
  return path.join('.');
}

// ---------------------------------------------------------------------------
// Sub-renderers (inline – no extra files)
// ---------------------------------------------------------------------------

function StringValue({
  value,
  fieldName,
  onUuidClick,
}: {
  value: string;
  fieldName?: string;
  onUuidClick?: (uuid: string) => void;
}) {
  const isUuidField = fieldName !== undefined && UUID_FIELDS.has(fieldName);

  if (isUuidField && onUuidClick) {
    return (
      <span
        className="text-green-700 dark:text-green-400 underline cursor-pointer hover:text-green-600 dark:hover:text-green-300"
        onClick={() => onUuidClick(value)}
        title={`Jump to ${value}`}
      >
        &quot;{value}&quot;
      </span>
    );
  }

  if (value.length > MAX_STRING_LEN) {
    const truncated = value.slice(0, MAX_STRING_LEN);
    return (
      <span className="text-green-700 dark:text-green-400">
        &quot;{truncated}
        <span className="text-gray-400 dark:text-gray-500">… ({value.length} chars)</span>&quot;
      </span>
    );
  }

  return <span className="text-green-700 dark:text-green-400">&quot;{value}&quot;</span>;
}

function PrimitiveValue({ value }: { value: unknown }) {
  if (value === null) return <span className="text-purple-600 dark:text-purple-400">null</span>;
  if (typeof value === 'boolean')
    return <span className="text-purple-600 dark:text-purple-400">{String(value)}</span>;
  if (typeof value === 'number')
    return <span className="text-orange-600 dark:text-orange-400">{String(value)}</span>;
  return <span className="text-gray-600 dark:text-gray-400">{String(value)}</span>;
}

// ---------------------------------------------------------------------------
// Recursive node renderer
// ---------------------------------------------------------------------------

interface JsonNodeProps {
  value: unknown;
  fieldName?: string;
  depth: number;
  path: ReadonlyArray<string | number>;
  collapsed: Record<string, boolean>;
  onToggle: (key: string) => void;
  onUuidClick?: (uuid: string) => void;
}

function JsonNode({
  value,
  fieldName,
  depth,
  path,
  collapsed,
  onToggle,
  onUuidClick,
}: JsonNodeProps) {
  const key = pathKey(path);
  const indent = '  '.repeat(depth);

  // --- primitives ---
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string') {
      return <StringValue value={value} fieldName={fieldName} onUuidClick={onUuidClick} />;
    }
    return <PrimitiveValue value={value} />;
  }

  // --- array ---
  if (Array.isArray(value)) {
    if (value.length === 0) return <span>{'[]'}</span>;

    const isCollapsed = collapsed[key] ?? depth >= AUTO_EXPAND_DEPTH;

    if (isCollapsed) {
      return (
        <span
          className="cursor-pointer text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
          onClick={() => onToggle(key)}
        >
          {'['} … {value.length} items{' ]'}
        </span>
      );
    }

    return (
      <>
        <span
          className="cursor-pointer hover:text-gray-600 dark:hover:text-gray-300"
          onClick={() => onToggle(key)}
        >
          {'['}
        </span>
        {'\n'}
        {value.map((item, i) => (
          <React.Fragment key={`${key}.${i}`}>
            {indent}
            {'  '}
            <JsonNode
              value={item}
              depth={depth + 1}
              path={[...path, i]}
              collapsed={collapsed}
              onToggle={onToggle}
              onUuidClick={onUuidClick}
            />
            {i < value.length - 1 ? ',' : ''}
            {'\n'}
          </React.Fragment>
        ))}
        {indent}
        {']'}
      </>
    );
  }

  // --- object ---
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return <span>{'{}'}</span>;

  const isCollapsed = collapsed[key] ?? depth >= AUTO_EXPAND_DEPTH;

  if (isCollapsed) {
    return (
      <span
        className="cursor-pointer text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
        onClick={() => onToggle(key)}
      >
        {'{'} … {entries.length} keys{' }'}
      </span>
    );
  }

  return (
    <>
      <span
        className="cursor-pointer hover:text-gray-600 dark:hover:text-gray-300"
        onClick={() => onToggle(key)}
      >
        {'{'}
      </span>
      {'\n'}
      {entries.map(([k, v], i) => (
        <React.Fragment key={`${key}.${k}`}>
          {indent}
          {'  '}
          <span className="text-sky-600 dark:text-sky-400">&quot;{k}&quot;</span>
          {': '}
          <JsonNode
            value={v}
            fieldName={k}
            depth={depth + 1}
            path={[...path, k]}
            collapsed={collapsed}
            onToggle={onToggle}
            onUuidClick={onUuidClick}
          />
          {i < entries.length - 1 ? ',' : ''}
          {'\n'}
        </React.Fragment>
      ))}
      {indent}
      {'}'}
    </>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export const RawJsonViewer = React.memo(function RawJsonViewer({
  data,
  onUuidClick,
}: RawJsonViewerProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleToggle = useCallback((key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return (
    <pre className="text-[11px] font-mono max-h-[400px] overflow-auto bg-gray-100 dark:bg-gray-900/50 rounded p-2 leading-relaxed whitespace-pre-wrap break-all text-gray-800 dark:text-gray-200">
      <JsonNode
        value={data}
        depth={0}
        path={[]}
        collapsed={collapsed}
        onToggle={handleToggle}
        onUuidClick={onUuidClick}
      />
    </pre>
  );
});
