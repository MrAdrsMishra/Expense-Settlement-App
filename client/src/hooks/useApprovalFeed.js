import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';

const VANISH_DELAY_MS = 3000;
const POLL_INTERVAL_MS = 4000;

/**
 * Shared hook for pending payment approvals, read-only waiting payments
 * recorded/paid by the user, and transient "Accepted" feedback that shows
 * across every member's Dashboard/Approvals view before vanishing.
 */
export function useApprovalFeed({ page = 1, onPendingCountChange, onVerified } = {}) {
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [myWaitingPayments, setMyWaitingPayments] = useState([]);
  const [transientAccepted, setTransientAccepted] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const vanishedIdsRef = useRef(new Set());
  const timersRef = useRef(new Map());

  const scheduleVanish = useCallback((paymentId) => {
    if (vanishedIdsRef.current.has(paymentId) || timersRef.current.has(paymentId)) {
      return;
    }
    const timer = setTimeout(() => {
      vanishedIdsRef.current.add(paymentId);
      timersRef.current.delete(paymentId);
      setTransientAccepted((prev) => prev.filter((item) => item.payment.id !== paymentId));
    }, VANISH_DELAY_MS);
    timersRef.current.set(paymentId, timer);
  }, []);

  const fetchFeed = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const data = await api.listPendingApprovals(page, 10);
        setPendingApprovals(data.pendingApprovals || []);
        setMyWaitingPayments(data.myWaitingPayments || []);
        setPagination(data.pagination || null);

        const incomingAccepted = (data.recentlyAccepted || []).filter(
          (item) => !vanishedIdsRef.current.has(item.payment.id)
        );
        if (incomingAccepted.length > 0) {
          setTransientAccepted((prev) => {
            const byId = new Map(prev.map((p) => [p.payment.id, p]));
            incomingAccepted.forEach((item) => {
              byId.set(item.payment.id, item);
              scheduleVanish(item.payment.id);
            });
            return Array.from(byId.values());
          });
          if (onVerified) onVerified();
        }

        if (onPendingCountChange) {
          onPendingCountChange(data.pagination?.totalItems || 0);
        }
      } catch (err) {
        if (!silent) setError(err.message || 'Failed to load approvals');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, onPendingCountChange, onVerified, scheduleVanish]
  );

  useEffect(() => {
    fetchFeed({ silent: false });
  }, [fetchFeed]);

  useEffect(() => {
    const interval = setInterval(() => {
      fetchFeed({ silent: true });
    }, POLL_INTERVAL_MS);

    const handleFocus = () => fetchFeed({ silent: true });
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [fetchFeed]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  const handleDecisionUpdated = useCallback(
    (updatedData) => {
      if (updatedData.payment.status === 'verified') {
        const pid = updatedData.payment.id;
        vanishedIdsRef.current.delete(pid);
        setTransientAccepted((prev) => {
          const filtered = prev.filter((item) => item.payment.id !== pid);
          return [updatedData, ...filtered];
        });
        scheduleVanish(pid);
        if (onVerified) onVerified();
      }
      fetchFeed({ silent: true });
    },
    [fetchFeed, onVerified, scheduleVanish]
  );

  const seenIds = new Set();
  const visibleItems = [];
  for (const list of [transientAccepted, pendingApprovals, myWaitingPayments]) {
    for (const item of list) {
      if (!seenIds.has(item.payment.id)) {
        seenIds.add(item.payment.id);
        visibleItems.push(item);
      }
    }
  }

  return {
    visibleItems,
    pendingApprovals,
    myWaitingPayments,
    transientAccepted,
    pagination,
    loading,
    error,
    setError,
    refreshFeed: fetchFeed,
    handleDecisionUpdated,
  };
}
