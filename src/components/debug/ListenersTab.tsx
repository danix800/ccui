import { Loader2, AlertTriangle } from 'lucide-react';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/contexts/useTheme';

import type { EventListenerStats } from '@/hooks/useMemoryDebug';

interface ListenersTabProps {
  stats: EventListenerStats | null;
  loading: boolean;
  onRefresh: () => void;
}

function SectionHeader({
  title,
  border,
  textSecondary,
}: {
  title: string;
  border: string;
  textSecondary: string;
}) {
  return (
    <div
      style={{
        fontSize: 11,
        color: textSecondary,
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        marginBottom: 4,
        borderBottom: `1px solid ${border}`,
        paddingBottom: 4,
      }}
    >
      {title}
    </div>
  );
}

function EventRow({
  name,
  count,
  warn,
  text,
}: {
  name: string;
  count: number;
  warn?: boolean;
  text: string;
}) {
  return (
    <div
      style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: 12 }}
    >
      <span style={{ color: text }}>{String(name)}</span>
      <span style={{ color: warn ? '#f44747' : '#569cd6', fontWeight: warn ? 600 : 400 }}>
        {count}
        {warn && (
          <AlertTriangle
            size={10}
            style={{ marginLeft: 4, display: 'inline', verticalAlign: 'middle' }}
          />
        )}
      </span>
    </div>
  );
}

const ListenersTab: React.FC<ListenersTabProps> = ({ stats, loading, onRefresh }) => {
  const { isDarkMode } = useTheme();
  const { t } = useTranslation('chat');

  // Fetch on first mount
  useEffect(() => {
    if (!stats) onRefresh();
  }, [stats, onRefresh]);

  const colors = isDarkMode
    ? {
        text: '#e5e7eb',
        textSecondary: '#9ca3af',
        border: '#374151',
        buttonBg: '#374151',
      }
    : {
        text: '#1e1e1e',
        textSecondary: '#666666',
        border: '#d0d0d0',
        buttonBg: '#e0e0e0',
      };

  return (
    <div
      style={{
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        overflow: 'auto',
        height: '100%',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: 13, color: colors.text, margin: 0 }}>
          {t('debug.listeners.title')}
        </h3>
        <button
          onClick={onRefresh}
          disabled={loading}
          style={{
            padding: '4px 12px',
            background: colors.buttonBg,
            color: colors.text,
            border: 'none',
            borderRadius: 2,
            cursor: 'pointer',
            fontSize: 11,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          {loading && <Loader2 size={10} className="animate-spin" />}
          {t('debug.listeners.refresh')}
        </button>
      </div>

      {!stats ? (
        <div style={{ color: colors.textSecondary, fontSize: 12 }}>
          {t('debug.listeners.loading')}
        </div>
      ) : (
        <>
          {/* Process Listeners */}
          <div>
            <SectionHeader
              title={t('debug.listeners.process', {
                total: stats.process.totalListeners,
                max: stats.process.maxListeners,
              })}
              border={colors.border}
              textSecondary={colors.textSecondary}
            />
            {stats.process.totalListeners > stats.process.maxListeners && (
              <div
                style={{
                  fontSize: 11,
                  color: '#f44747',
                  marginBottom: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <AlertTriangle size={12} />
                {t('debug.listeners.exceedMax', { max: stats.process.maxListeners })}
              </div>
            )}
            {Object.entries(stats.process.events).map(([evt, count]) => (
              <EventRow
                key={evt}
                name={evt}
                count={count}
                warn={count > stats.process.maxListeners}
                text={colors.text}
              />
            ))}
          </div>

          {/* WebSocket Server */}
          {stats.websocketServer && (
            <div>
              <SectionHeader
                title={t('debug.listeners.websocketServer', {
                  clients: stats.websocketServer.connectedClients,
                })}
                border={colors.border}
                textSecondary={colors.textSecondary}
              />
              {Object.entries(stats.websocketServer.events).map(([evt, count]) => (
                <EventRow key={evt} name={evt} count={count} text={colors.text} />
              ))}
            </div>
          )}

          {/* PTY Sessions */}
          <div>
            <SectionHeader
              title={t('debug.listeners.ptySessions', {
                active: stats.ptySessions.activeCount,
              })}
              border={colors.border}
              textSecondary={colors.textSecondary}
            />
            {stats.ptySessions.sessions.length === 0 ? (
              <div style={{ fontSize: 12, color: colors.textSecondary }}>
                {t('debug.listeners.noActiveSessions')}
              </div>
            ) : (
              stats.ptySessions.sessions.map((s) => (
                <div
                  key={s.key}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    padding: '2px 0',
                  }}
                >
                  <span style={{ color: colors.text }}>{s.key}</span>
                  <span
                    style={{ color: s.status === 'running' ? '#4ec9b0' : colors.textSecondary }}
                  >
                    {s.status} {s.hasWebSocket ? '(ws)' : ''}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Default Max Listeners */}
          <div style={{ fontSize: 11, color: colors.textSecondary }}>
            EventEmitter.defaultMaxListeners = {stats.defaultMaxListeners}
          </div>
        </>
      )}
    </div>
  );
};

export default ListenersTab;
