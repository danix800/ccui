// src/components/inbox/InboxEmpty.tsx
//
// S6 spec §9.4 — empty state when the active tab has zero items.

import React from 'react';

const InboxEmpty: React.FC = () => {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
      <div className="text-lg font-medium text-foreground">
        ✓ No active triages — conductor is watching
      </div>
      <div className="text-sm text-muted-foreground">New triages will appear here.</div>
    </div>
  );
};

export default InboxEmpty;
