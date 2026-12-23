/** Fired in the browser when data changed elsewhere; self-fetching panels reload quietly. */
export const LIVE_CHANGE_EVENT = 'bhd-r-live-change';

/** Other tabs of the same browser hear a local save immediately, without waiting for the pulse. */
export const LIVE_SYNC_CHANNEL = 'bhd-r-live-sync';
