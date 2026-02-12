import React, { useRef } from 'react';

import useKeyboardNavigation from '../hooks/useKeyboardNavigation';
import useMenuPositioning from '../hooks/useMenuOperations';
import { processCommands, namespaceLabels, namespaceIcons } from '../utils/commandGrouper';

import type { CSSProperties } from 'react';

interface Command {
  name: string;
  description?: string;
  namespace?: string;
  metadata?: {
    type?: string;
  };
}

interface CommandWithIndex extends Command {
  globalIndex: number;
}

interface Position {
  top: number;
  left: number;
}

interface CommandMenuProps {
  commands?: Command[];
  left?: number;
  onClose?: () => void;
  onSelect?: (command: Command, index: number, isHover: boolean) => void;
  position?: Position;
  selectedIndex?: number;
  isOpen?: boolean;
  frequentCommands?: Command[];
}

/**
 * CommandMenu - Autocomplete dropdown for slash commands
 *
 * @param {Array} commands - Array of command objects to display
 * @param {number} selectedIndex - Currently selected command index
 * @param {Function} onSelect - Callback when a command is selected
 * @param {Function} onClose - Callback when menu should close
 * @param {Object} position - Position object { top, left } for absolute positioning
 * @param {boolean} isOpen - Whether the menu is open
 * @param {Array} frequentCommands - Array of frequently used command objects
 */
const CommandMenu: React.FC<CommandMenuProps> = ({
  commands = [],
  selectedIndex = -1,
  onSelect,
  onClose,
  position = { top: 0, left: 0 },
  isOpen = false,
  frequentCommands = [],
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  // Use custom hooks for positioning and navigation
  const { menuPosition } = useMenuPositioning(position, isOpen, onClose ?? (() => {}), menuRef);
  const selectedItemRef = useKeyboardNavigation(selectedIndex, menuRef);

  if (!isOpen) {
    return null;
  }

  // Show a message if no commands are available
  if (commands.length === 0) {
    return (
      <div
        ref={menuRef}
        className="command-menu command-menu-empty"
        style={{
          ...(menuPosition as CSSProperties),
          maxHeight: '300px',
          borderRadius: '8px',
          boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
          zIndex: 1000,
          padding: '20px',
          opacity: 1,
          transform: 'translateY(0)',
          transition: 'opacity 150ms ease-in-out, transform 150ms ease-in-out',
          textAlign: 'center',
        }}
      >
        No commands available
      </div>
    );
  }

  // Process commands using utility
  const { groupedCommands, orderedNamespaces, commandsWithIndex } = processCommands(
    commands,
    frequentCommands
  );

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Available commands"
      className="command-menu"
      style={{
        ...(menuPosition as CSSProperties),
        maxHeight: '300px',
        overflowY: 'auto',
        borderRadius: '8px',
        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
        zIndex: 1000,
        padding: '8px',
        opacity: isOpen ? 1 : 0,
        transform: isOpen ? 'translateY(0)' : 'translateY(-10px)',
        transition: 'opacity 150ms ease-in-out, transform 150ms ease-in-out',
      }}
    >
      {orderedNamespaces.map((namespace: string) => (
        <div key={namespace} className="command-group">
          {orderedNamespaces.length > 1 && (
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                textTransform: 'uppercase',
                color: '#6b7280',
                padding: '8px 12px 4px',
                letterSpacing: '0.05em',
              }}
            >
              {namespaceLabels[namespace] || namespace}
            </div>
          )}
          {(groupedCommands[namespace] as any)?.map((command: Command) => {
            const cmdWithIndex = (commandsWithIndex as any).find(
              (c: CommandWithIndex) => c.name === command.name && c.namespace === namespace
            );
            const isSelected = cmdWithIndex && cmdWithIndex.globalIndex === selectedIndex;

            return (
              <div
                key={`${namespace}-${command.name}`}
                ref={isSelected ? (selectedItemRef as React.RefObject<HTMLDivElement>) : null}
                role="option"
                aria-selected={isSelected}
                className="command-item"
                onMouseEnter={() =>
                  onSelect && cmdWithIndex && onSelect(command, cmdWithIndex.globalIndex, true)
                }
                onClick={() =>
                  onSelect && cmdWithIndex && onSelect(command, cmdWithIndex.globalIndex, false)
                }
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  backgroundColor: isSelected ? '#eff6ff' : 'transparent',
                  transition: 'background-color 100ms ease-in-out',
                  marginBottom: '2px',
                }}
                onMouseDown={(e) => e.preventDefault()} // Prevent textarea blur
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: command.description ? '4px' : 0,
                    }}
                  >
                    {/* Command icon based on namespace */}
                    <span
                      style={{
                        fontSize: '16px',
                        flexShrink: 0,
                      }}
                    >
                      {namespaceIcons[namespace]}
                    </span>

                    {/* Command name */}
                    <span
                      style={{
                        fontWeight: 600,
                        fontSize: '14px',
                        color: '#111827',
                        fontFamily: 'monospace',
                      }}
                    >
                      {command.name}
                    </span>

                    {/* Command metadata badge */}
                    {command.metadata?.type && (
                      <span
                        className="command-metadata-badge"
                        style={{
                          fontSize: '10px',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: '#f3f4f6',
                          color: '#6b7280',
                          fontWeight: 500,
                        }}
                      >
                        {command.metadata.type}
                      </span>
                    )}
                  </div>

                  {/* Command description */}
                  {command.description && (
                    <div
                      style={{
                        fontSize: '13px',
                        color: '#6b7280',
                        marginLeft: '24px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {command.description}
                    </div>
                  )}
                </div>

                {/* Selection indicator */}
                {isSelected && (
                  <span
                    style={{
                      marginLeft: '8px',
                      color: '#3b82f6',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    ↵
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {/* Default light mode styles */}
      <style>{`
        .command-menu {
          background-color: white;
          border: 1px solid #e5e7eb;
        }
        .command-menu-empty {
          color: #6b7280;
        }

        @media (prefers-color-scheme: dark) {
          .command-menu {
            background-color: #1f2937 !important;
            border: 1px solid #374151 !important;
          }
          .command-menu-empty {
            color: #9ca3af !important;
          }
          .command-item[aria-selected="true"] {
            background-color: #1e40af !important;
          }
          .command-item span:not(.command-metadata-badge) {
            color: #f3f4f6 !important;
          }
          .command-metadata-badge {
            background-color: #f3f4f6 !important;
            color: #6b7280 !important;
          }
          .command-item div {
            color: #d1d5db !important;
          }
          .command-group > div:first-child {
            color: #9ca3af !important;
          }
        }
      `}</style>
    </div>
  );
};

export default CommandMenu;
