import { Loader2, AlertTriangle } from 'lucide-react';
import React, { useEffect } from 'react';

import type { EventListenerStats } from '@/hooks/useMemoryDebug';

interface ListenersTabProps {
  stats: EventListenerStats | null;
  loading: boolean;
  onRefresh: () => void;
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div
      style={{
        fontSize: 11,
        color: '#808080',
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        marginBottom: 4,
        borderBottom: '1px solid #3c3c3c',
        paddingBottom: 4,
      }}
    >
      {title}
    </div>
  );
}

function EventRow({ name, count, warn }: { name: string; count: number; warn?: boolean }) {
  return (
    <div
      style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', fontSize: 12 }}
    >
      <span style={{ color: '#d4d4d4' }}>{String(name)}</span>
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
  // Fetch on first mount
  useEffect(() => {
    if (!stats) onRefresh();
  }, [stats, onRefresh]);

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
        <h3 style={{ fontSize: 13, color: '#d4d4d4', margin: 0 }}>Event Listeners</h3>
        <button
          onClick={onRefresh}
          disabled={loading}
          style={{
            padding: '4px 12px',
            background: '#3c3c3c',
            color: '#d4d4d4',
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
          Refresh
        </button>
      </div>

      {!stats ? (
        <div style={{ color: '#808080', fontSize: 12 }}>Loading...</div>
      ) : (
        <>
          {/* Process Listeners */}
          <div>
            <SectionHeader
              title={`Process (total: ${stats.process.totalListeners}, max: ${stats.process.maxListeners})`}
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
                Listeners exceed maxListeners ({stats.process.maxListeners})!
              </div>
            )}
            {Object.entries(stats.process.events).map(([evt, count]) => (
              <EventRow
                key={evt}
                name={evt}
                count={count}
                warn={count > stats.process.maxListeners}
              />
            ))}
          </div>

          {/* WebSocket Server */}
          {stats.websocketServer && (
            <div>
              <SectionHeader
                title={`WebSocket Server (clients: ${stats.websocketServer.connectedClients})`}
              />
              {Object.entries(stats.websocketServer.events).map(([evt, count]) => (
                <EventRow key={evt} name={evt} count={count} />
              ))}
            </div>
          )}

          {/* PTY Sessions */}
          <div>
            <SectionHeader title={`PTY Sessions (active: ${stats.ptySessions.activeCount})`} />
            {stats.ptySessions.sessions.length === 0 ? (
              <div style={{ fontSize: 12, color: '#808080' }}>No active sessions</div>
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
                  <span style={{ color: '#d4d4d4' }}>{s.key}</span>
                  <span style={{ color: s.status === 'running' ? '#4ec9b0' : '#808080' }}>
                    {s.status} {s.hasWebSocket ? '(ws)' : ''}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Default Max Listeners */}
          <div style={{ fontSize: 11, color: '#808080' }}>
            EventEmitter.defaultMaxListeners = {stats.defaultMaxListeners}
          </div>
        </>
      )}
    </div>
  );
};

export default ListenersTab;
