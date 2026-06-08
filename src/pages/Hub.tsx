// src/pages/Hub.tsx
//
// /hub route. Thin wrapper around <HubBoard /> — see
// src/components/hub/HubBoard.tsx for the actual UI and state.
// Kept as its own page component so React Router can mount it as a
// route and so e2e tests can target the /hub URL without rendering
// the surrounding ChatInterface chrome.

import React from 'react';

import HubBoard from '@/components/hub/HubBoard';

const Hub: React.FC = () => <HubBoard />;

export default Hub;
